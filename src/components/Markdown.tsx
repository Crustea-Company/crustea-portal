import type { ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { createHeadingSlugger } from "@/lib/procedures";
import { findRanges } from "@/lib/search";

type HastNode = {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
};

// Bungkus kata yang dicari dengan <mark> (dipakai pencarian di halaman Prosedur).
function rehypeMark(terms: string[]) {
  const split = (text: string): HastNode[] => {
    const ranges = findRanges(text, terms);
    if (ranges.length === 0) return [{ type: "text", value: text }];
    const out: HastNode[] = [];
    let pos = 0;
    for (const [a, b] of ranges) {
      if (a > pos) out.push({ type: "text", value: text.slice(pos, a) });
      out.push({ type: "element", tagName: "mark", properties: {}, children: [{ type: "text", value: text.slice(a, b) }] });
      pos = b;
    }
    if (pos < text.length) out.push({ type: "text", value: text.slice(pos) });
    return out;
  };
  const walk = (node: HastNode) => {
    if (!node.children) return;
    node.children = node.children.flatMap((c) => {
      if (c.type === "text") return split(c.value ?? "");
      walk(c);
      return [c];
    });
  };
  return () => (tree: HastNode) => walk(tree);
}

function plainTextOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(plainTextOf).join("");
  if (node && typeof node === "object" && "props" in node) {
    const props = (node as { props?: { children?: ReactNode } }).props;
    return plainTextOf(props?.children ?? "");
  }
  return "";
}

// Menampilkan teks berformat (judul, tebal, daftar, tabel, link) untuk isi prosedur.
// highlight: kata (sudah dinormalkan, lihat searchTerms) yang diberi warna.
// mode="reader": tata letak baca lega + ID sub-bab untuk Daftar Isi otomatis.
export default function Markdown({
  children,
  highlight,
  mode = "default",
  slugger,
}: {
  children: string;
  highlight?: string[];
  mode?: "default" | "reader";
  slugger?: (text: string) => string;
}) {
  const reader = mode === "reader";
  const nextSlug = slugger ?? createHeadingSlugger();

  return (
    <div className={reader ? "text-[15px] leading-7 text-slate-800" : "text-sm leading-relaxed text-slate-800"}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={highlight?.length ? [rehypeMark(highlight)] : []}
        components={{
          h1: ({ children: c, ...p }) => {
            const id = reader ? nextSlug(plainTextOf(c)) : undefined;
            return (
              <h2
                id={id}
                className={
                  reader
                    ? "scroll-mt-24 mb-3.5 mt-8 flex items-center gap-2.5 border-b border-slate-100 pb-2 text-lg font-bold text-brand-900 first:mt-0 sm:text-xl"
                    : "mb-3 mt-6 text-xl font-bold text-brand-900 first:mt-0"
                }
                {...p}
              >
                {reader && <span className="h-5 w-1 shrink-0 rounded-full bg-brand-600" aria-hidden />}
                <span>{c}</span>
              </h2>
            );
          },
          h2: ({ children: c, ...p }) => {
            const id = reader ? nextSlug(plainTextOf(c)) : undefined;
            return (
              <h2
                id={id}
                className={
                  reader
                    ? "scroll-mt-24 mb-3.5 mt-8 flex items-center gap-2.5 border-b border-slate-100 pb-2 text-[17px] font-bold text-brand-900 first:mt-0 sm:text-lg"
                    : "mb-3 mt-6 text-lg font-bold text-brand-900 first:mt-0"
                }
                {...p}
              >
                {reader && <span className="h-5 w-1 shrink-0 rounded-full bg-brand-600" aria-hidden />}
                <span>{c}</span>
              </h2>
            );
          },
          h3: ({ children: c, ...p }) => {
            const id = reader ? nextSlug(plainTextOf(c)) : undefined;
            return (
              <h3
                id={id}
                className={
                  reader
                    ? "scroll-mt-24 mb-2.5 mt-6 text-[15px] font-bold text-slate-900 sm:text-base"
                    : "mb-2 mt-5 font-semibold text-slate-900"
                }
                {...p}
              >
                {c}
              </h3>
            );
          },
          p: (p) => <p className={reader ? "mb-4 last:mb-0" : "mb-3"} {...p} />,
          ul: (p) => (
            <ul
              className={
                reader
                  ? "mb-4 list-disc space-y-2 pl-5 marker:text-brand-600"
                  : "mb-3 list-disc space-y-1 pl-5"
              }
              {...p}
            />
          ),
          ol: (p) => (
            <ol
              className={
                reader
                  ? "mb-4 list-decimal space-y-2.5 pl-6 marker:font-bold marker:text-brand-700"
                  : "mb-3 list-decimal space-y-1 pl-5"
              }
              {...p}
            />
          ),
          li: (p) => <li className={reader ? "pl-1" : undefined} {...p} />,
          hr: () => <hr className={reader ? "my-6 border-slate-200" : "my-4 border-slate-200"} />,
          a: ({ href, ...p }) => (
            <a
              href={href}
              className="font-medium text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-900 hover:decoration-brand-600"
              {...(href?.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {})}
              {...p}
            />
          ),
          blockquote: (p) => (
            <blockquote
              className={
                reader
                  ? "mb-4 rounded-xl border border-brand-200/70 border-l-4 border-l-logo-lime bg-brand-50/50 px-4 py-3 text-sm leading-relaxed text-slate-700 [&>p:last-child]:mb-0"
                  : "mb-3 rounded-r-lg border-l-4 border-logo-lime bg-slate-50 px-3 py-2 text-slate-700"
              }
              {...p}
            />
          ),
          table: (p) => (
            <div className={reader ? "mb-5 overflow-x-auto rounded-xl border border-slate-200 shadow-2xs" : "mb-4 overflow-x-auto rounded-xl border border-slate-200"}>
              <table className={reader ? "w-full min-w-[540px] text-left text-xs sm:text-[13px]" : "w-full min-w-[640px] text-left text-xs"} {...p} />
            </div>
          ),
          thead: (p) => <thead className={reader ? "bg-brand-50/60 text-brand-950" : "bg-slate-50 text-slate-600"} {...p} />,
          tbody: (p) => <tbody className={reader ? "[&>tr:nth-child(even)]:bg-slate-50/60" : undefined} {...p} />,
          th: (p) => <th className={reader ? "px-3.5 py-2.5 font-semibold" : "px-3 py-2 font-semibold"} {...p} />,
          td: (p) => <td className={reader ? "border-t border-slate-100 px-3.5 py-2.5 align-top" : "border-t border-slate-100 px-3 py-2 align-top"} {...p} />,
          // Gambar ilustrasi (lihat procedure-images.ts): selebar layar, klik untuk memperbesar.
          img: ({ src, alt }) => (
            <a href={typeof src === "string" ? src : undefined} target="_blank" rel="noopener noreferrer" className="my-4 block">
              {/* eslint-disable-next-line @next/next/no-img-element -- gambar di balik login, bukan aset statis */}
              <img src={typeof src === "string" ? src : undefined} alt={alt ?? ""} loading="lazy" className="mx-auto block max-h-[32rem] w-auto max-w-full rounded-xl border border-slate-200 shadow-sm" />
              {alt && <span className="mt-1.5 block text-center text-xs text-slate-500">{alt}</span>}
            </a>
          ),
          mark: (p) => <mark className="rounded bg-amber-200/70 px-0.5 text-inherit" {...p} />,
          code: (p) => <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[0.85em] text-slate-800" {...p} />,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
