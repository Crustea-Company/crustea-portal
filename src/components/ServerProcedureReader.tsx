// Perender SOP sisi server (tanpa "use client"): merender seluruh Markdown (react-markdown +
// remark-gfm, ~146 KB) di server sehingga browser HP tidak perlu mengunduhnya sama sekali,
// sambil tetap menjaga 5 blok visual & filter peran 100% interaktif lewat komponen klien ringan.
import Markdown from "@/components/Markdown";
import {
  InteractiveCardsBlock,
  InteractiveChecklistBlock,
  InteractiveFlowBlock,
  InteractiveTabsBlock,
  ProcedureRoleShell,
} from "@/components/ProcedureReaderInteractive";
import { createHeadingSlugger } from "@/lib/procedures";
import { extractProcedureRoles, parseProcedureVisuals } from "@/lib/procedure-visuals";

export default function ServerProcedureReader({
  body,
  canManage = false,
  showRoleFilter = true,
}: {
  body: string;
  canManage?: boolean;
  showRoleFilter?: boolean;
}) {
  const segments = parseProcedureVisuals(body);
  const roles = extractProcedureRoles(segments);
  const slugger = createHeadingSlugger();

  return (
    <ProcedureRoleShell roles={roles} showRoleFilter={showRoleFilter}>
      {segments.map((seg, idx) => {
        if (seg.type === "markdown") {
          return (
            <Markdown key={idx} mode="reader" slugger={slugger}>
              {seg.content}
            </Markdown>
          );
        }
        if (seg.type === "flow") {
          return (
            <InteractiveFlowBlock
              key={idx}
              title={seg.title}
              rule={seg.rule}
              steps={seg.steps.map((step) => ({
                title: step.title,
                pics: step.pics,
                sla: step.sla,
                output: step.output,
                status: step.status,
                renderedBody: step.body ? <Markdown mode="reader">{step.body}</Markdown> : null,
              }))}
            />
          );
        }
        if (seg.type === "tabs") {
          return (
            <InteractiveTabsBlock
              key={idx}
              title={seg.title}
              items={seg.items.map((item) => ({
                label: item.label,
                renderedBody: <Markdown mode="reader">{item.body}</Markdown>,
              }))}
            />
          );
        }
        if (seg.type === "cards") {
          return (
            <InteractiveCardsBlock
              key={idx}
              title={seg.title}
              items={seg.items.map((card) => ({
                title: card.title,
                badge: card.badge,
                color: card.color,
                sla: card.sla,
                pics: card.pics,
                renderedBody: card.body ? <Markdown mode="reader">{card.body}</Markdown> : null,
              }))}
            />
          );
        }
        if (seg.type === "checklist") {
          return <InteractiveChecklistBlock key={idx} block={seg} />;
        }
        if (seg.type === "internal") {
          if (!canManage) return null;
          return (
            <details
              key={idx}
              className="my-2 rounded-2xl border border-dashed border-slate-300 bg-slate-50/80 p-4 print:hidden"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-bold text-slate-700 [&::-webkit-details-marker]:hidden">
                <span className="flex items-center gap-2">
                  <span aria-hidden>🔒</span>
                  <span>{seg.title}</span>
                  <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                    Khusus Admin, CEO, &amp; CA
                  </span>
                </span>
                <span className="text-slate-400">Buka / tutup ▾</span>
              </summary>
              <div className="mt-3 border-t border-slate-200 pt-3 text-xs leading-relaxed text-slate-700">
                <Markdown mode="reader">{seg.body}</Markdown>
              </div>
            </details>
          );
        }
        return null;
      })}
    </ProcedureRoleShell>
  );
}
