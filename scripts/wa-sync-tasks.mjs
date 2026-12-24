/**
 * Sinkronisasi WhatsApp MCP (whatsapp.db) -> Crustea Portal (Supabase)
 *
 * Cara pakai (dari root folder crustea-portal):
 *   1. Tarik data terbaru (Supabase + WhatsApp):
 *      node --env-file=.env.local scripts/wa-sync-tasks.mjs pull
 *      (opsional: --hours 24 untuk override jendela waktu)
 *
 *   2. Minta Gemini / Antigravity membaca scripts/wa-sync-context.json
 *      dan menghasilkan scripts/wa-sync-plan.json
 *
 *   3. Pratinjau rencana perubahan (dry-run, aman tanpa mengubah DB):
 *      node --env-file=.env.local scripts/wa-sync-tasks.mjs preview
 *
 *   4. Terapkan perubahan ke Supabase & perbarui checkpoint waktu:
 *      node --env-file=.env.local scripts/wa-sync-tasks.mjs apply
 */

import { createClient } from "@supabase/supabase-js";
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = join(__dirname, "wa-sync-config.json");
const CONTEXT_PATH = join(__dirname, "wa-sync-context.json");
const PLAN_PATH = join(__dirname, "wa-sync-plan.json");
const HISTORY_DIR = join(__dirname, "wa-sync-history");

const VALID_STATUSES = new Set(["not_started", "on_going", "pending", "done"]);

function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    console.error("Error: NEXT_PUBLIC_SUPABASE_URL atau SUPABASE_SECRET_KEY tidak ditemukan.");
    console.error("Jalankan dengan: node --env-file=.env.local scripts/wa-sync-tasks.mjs <pull|preview|apply>");
    process.exit(1);
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

function loadConfig() {
  return JSON.parse(readFileSync(CONFIG_PATH, "utf8"));
}

function formatWib(ms) {
  return new Date(ms + 7 * 3600 * 1000).toISOString().replace("Z", "+07:00");
}

function parseHoursArg(args) {
  const idx = args.indexOf("--hours");
  if (idx !== -1 && args[idx + 1]) {
    const h = Number(args[idx + 1]);
    if (!Number.isNaN(h) && h > 0) return h;
  }
  return null;
}

async function cmdPull(args) {
  const config = loadConfig();
  const sb = getSupabase();

  const overrideHours = parseHoursArg(args);
  const sinceMs = overrideHours
    ? Date.now() - overrideHours * 3600 * 1000
    : Date.parse(config.last_sync_ts);
  const pulledAtMs = Date.now();

  console.log(`Menarik data Supabase & pesan WA sejak ${formatWib(sinceMs)}...`);

  // 1. Tarik data referensi & tugas dari Supabase
  const [deptsRes, empsRes, sprintsRes, progsRes, tasksRes] = await Promise.all([
    sb.from("departments").select("code, name").order("code"),
    sb.from("employees").select("id, full_name, dept_code, is_active").eq("is_active", true).order("full_name"),
    sb.from("sprints").select("id, name, start_date, end_date").order("id", { ascending: false }).limit(10),
    sb.from("programs").select("id, name").order("name"),
    sb.from("tasks")
      .select("id, code, dept_code, title, workstream, output, status, start_date, deadline, is_priority, sprint_id, program_id, notes, checklist, task_people(employee_id, role)")
      .order("dept_code")
      .order("code"),
  ]);

  for (const [label, res] of [
    ["departments", deptsRes],
    ["employees", empsRes],
    ["sprints", sprintsRes],
    ["programs", progsRes],
    ["tasks", tasksRes],
  ]) {
    if (res.error) throw new Error(`Gagal baca tabel ${label}: ${res.error.message}`);
  }

  const empNameById = new Map(empsRes.data.map((e) => [e.id, e.full_name]));
  const tasks = tasksRes.data.map((t) => ({
    id: t.id,
    code: t.code,
    dept_code: t.dept_code,
    title: t.title,
    workstream: t.workstream,
    output: t.output,
    status: t.status,
    start_date: t.start_date,
    deadline: t.deadline,
    is_priority: t.is_priority,
    sprint_id: t.sprint_id,
    program_id: t.program_id,
    notes: t.notes,
    pics: (t.task_people || []).filter((p) => p.role === "pic").map((p) => empNameById.get(p.employee_id) || p.employee_id),
    supports: (t.task_people || []).filter((p) => p.role === "support").map((p) => empNameById.get(p.employee_id) || p.employee_id),
  }));

  // 2. Tarik pesan baru dari WhatsApp MCP (read-only)
  if (!existsSync(config.whatsapp_db_path)) {
    throw new Error(`Database WhatsApp tidak ditemukan di: ${config.whatsapp_db_path}`);
  }
  const waDb = new DatabaseSync(config.whatsapp_db_path, { readOnly: true });
  const whitelist = new Set(config.whitelisted_groups || []);
  const excludedPrefixes = config.excluded_prefixes || ["Portal - "];

  const waRows = waDb.prepare(`
    SELECT m.ts, c.name as chat_name, m.sender_name, ct.name as contact_name, ct.notify as contact_notify,
           m.from_me, m.type, m.text
    FROM messages m
    JOIN chats c ON m.chat_jid = c.jid
    LEFT JOIN contacts ct ON m.sender_jid = ct.jid
    WHERE c.is_group = 1
      AND m.ts > ?
      AND m.type NOT IN ('protocolMessage', 'reactionMessage')
    ORDER BY c.name, m.ts ASC
  `).all(sinceMs);
  waDb.close();

  const messagesByGroup = {};
  let totalWaMsgs = 0;

  for (const r of waRows) {
    const name = r.chat_name || "";
    if (!name || excludedPrefixes.some((p) => name.startsWith(p))) continue;
    if (whitelist.size > 0 && !whitelist.has(name)) continue;

    if (!messagesByGroup[name]) messagesByGroup[name] = [];
    messagesByGroup[name].push({
      time: formatWib(r.ts).slice(0, 16).replace("T", " "),
      sender: r.from_me ? config.author_name : (r.contact_name || r.contact_notify || r.sender_name || "Unknown"),
      type: r.type,
      text: (r.text || "").trim(),
    });
    totalWaMsgs++;
  }

  const context = {
    pulled_at: formatWib(pulledAtMs),
    since: formatWib(sinceMs),
    author_name: config.author_name,
    departments: deptsRes.data,
    employees: empsRes.data,
    sprints: sprintsRes.data,
    programs: progsRes.data,
    tasks,
    whatsapp_messages_by_group: messagesByGroup,
  };

  writeFileSync(CONTEXT_PATH, JSON.stringify(context, null, 2), "utf8");
  console.log(`Selesai! Tersimpan di scripts/wa-sync-context.json`);
  console.log(`- Tugas di Portal: ${tasks.length}`);
  console.log(`- Pesan WA baru: ${totalWaMsgs} pesan dari ${Object.keys(messagesByGroup).length} grup whitelist`);
}

async function cmdApply(dryRun) {
  if (!existsSync(PLAN_PATH)) {
    console.error("File scripts/wa-sync-plan.json belum ada. Buat rencana update dulu bersama Gemini.");
    process.exit(1);
  }
  const config = loadConfig();
  const plan = JSON.parse(readFileSync(PLAN_PATH, "utf8"));
  const sb = getSupabase();

  // Cari author_id untuk task_notes
  const { data: emps, error: empErr } = await sb
    .from("employees")
    .select("id, full_name")
    .eq("is_active", true);
  if (empErr) throw empErr;

  const empByName = new Map(emps.map((e) => [e.full_name.toLowerCase().trim(), e.id]));
  const authorId = empByName.get((config.author_name || "").toLowerCase().trim()) || null;

  const updates = plan.updates || [];
  const creates = plan.creates || [];

  console.log(dryRun ? "=== PRATINJAU (DRY-RUN, TIDAK MENGUBAH DATABASE) ===" : "=== MENERAPKAN KE SUPABASE ===");
  console.log(`Rencana: ${updates.length} update tugas, ${creates.length} tugas baru.\n`);

  // 1. Proses UPDATE tugas eksisting
  for (const u of updates) {
    if (!u.task_id) {
      console.warn(`[SKIP] Update tanpa task_id:`, u);
      continue;
    }
    const patch = {};
    if (u.status) {
      if (!VALID_STATUSES.has(u.status)) {
        console.warn(`[SKIP] Status tidak valid "${u.status}" pada ${u.code || u.task_id}`);
        continue;
      }
      patch.status = u.status;
    }
    if (u.deadline !== undefined) patch.deadline = u.deadline;
    if (u.notes !== undefined) patch.notes = u.notes;

    const tag = u.source_group && u.source_date ? `[Sumber: ${u.source_group} · ${u.source_date}]` : "";
    const commentBody = u.comment ? `${u.comment}${tag ? `\n${tag}` : ""}` : null;

    console.log(`[UPDATE] ${u.code || u.task_id} — ${u.title || ""}`);
    if (Object.keys(patch).length > 0) console.log(`  Field: ${JSON.stringify(patch)}`);
    if (commentBody) console.log(`  Komentar: ${commentBody.replace(/\n/g, " | ")}`);

    if (!dryRun) {
      if (Object.keys(patch).length > 0) {
        const { error } = await sb.from("tasks").update(patch).eq("id", u.task_id);
        if (error) console.error(`  -> GAGAL update tasks: ${error.message}`);
      }
      if (commentBody && authorId) {
        const { error } = await sb.from("task_notes").insert({
          task_id: u.task_id,
          author_id: authorId,
          body: commentBody,
        });
        if (error) console.error(`  -> GAGAL tambah task_notes: ${error.message}`);
      }
    }
  }

  // 2. Proses CREATE tugas baru
  for (const c of creates) {
    const status = VALID_STATUSES.has(c.status) ? c.status : "not_started";
    const picIds = (c.pics || [])
      .map((name) => empByName.get(name.toLowerCase().trim()))
      .filter(Boolean);
    const supportIds = (c.supports || [])
      .map((name) => empByName.get(name.toLowerCase().trim()))
      .filter((id) => id && !picIds.includes(id));

    if (picIds.length === 0) {
      console.warn(`[SKIP CREATE] "${c.title}" — minimal 1 PIC valid diperlukan.`);
      continue;
    }

    const tag = c.source_group && c.source_date ? `[Sumber: ${c.source_group} · ${c.source_date}]` : "";
    const notesText = [c.notes, tag].filter(Boolean).join("\n");

    console.log(`[CREATE] [${c.dept_code}] ${c.title} (status=${status}, PIC=${(c.pics || []).join(", ")})`);

    if (!dryRun) {
      const { data: inserted, error } = await sb
        .from("tasks")
        .insert({
          dept_code: c.dept_code,
          title: c.title,
          workstream: c.workstream || null,
          output: c.output || null,
          status,
          start_date: c.start_date || null,
          deadline: c.deadline || null,
          is_priority: Boolean(c.is_priority),
          sprint_id: c.sprint_id ?? null,
          program_id: c.program_id ?? null,
          notes: notesText || null,
        })
        .select("id, code")
        .single();

      if (error) {
        console.error(`  -> GAGAL insert tasks: ${error.message}`);
        continue;
      }

      const peopleRows = [
        ...picIds.map((id) => ({ task_id: inserted.id, employee_id: id, role: "pic" })),
        ...supportIds.map((id) => ({ task_id: inserted.id, employee_id: id, role: "support" })),
      ];
      const { error: pErr } = await sb.from("task_people").insert(peopleRows);
      if (pErr) console.error(`  -> GAGAL insert task_people: ${pErr.message}`);
      else console.log(`  -> Berhasil dibuat: ${inserted.code || inserted.id}`);
    }
  }

  // 3. Perbarui checkpoint & arsipkan plan
  if (!dryRun) {
    if (plan.pulled_at) {
      config.last_sync_ts = plan.pulled_at;
      writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), "utf8");
      console.log(`\nCheckpoint last_sync_ts diperbarui ke: ${config.last_sync_ts}`);
    }
    if (!existsSync(HISTORY_DIR)) mkdirSync(HISTORY_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    writeFileSync(join(HISTORY_DIR, `plan-${stamp}.json`), JSON.stringify(plan, null, 2), "utf8");
    console.log(`Arsip plan disimpan di scripts/wa-sync-history/plan-${stamp}.json`);
  }
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === "pull") {
  await cmdPull(args);
} else if (cmd === "preview") {
  await cmdApply(true);
} else if (cmd === "apply") {
  await cmdApply(false);
} else {
  console.log("Pemakaian: node --env-file=.env.local scripts/wa-sync-tasks.mjs <pull|preview|apply>");
}
