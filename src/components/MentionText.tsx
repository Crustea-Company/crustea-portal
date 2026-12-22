import { splitMentionSegments, type MentionPerson } from "@/lib/mentions";

/** Menampilkan teks komentar/catatan sambil menyorot `@Nama` rekan kerja secara rapi. */
export default function MentionText({
  text,
  people,
  className,
}: {
  text: string;
  people?: Pick<MentionPerson, "full_name">[];
  className?: string;
}) {
  if (!people || people.length === 0 || !text.includes("@")) {
    return <p className={className}>{text}</p>;
  }
  const segments = splitMentionSegments(text, people);
  return (
    <p className={className}>
      {segments.map((seg, i) =>
        seg.type === "mention" ? (
          <span
            key={i}
            className="rounded bg-brand-100 px-1 py-0.5 font-semibold text-brand-900"
          >
            {seg.value}
          </span>
        ) : (
          <span key={i}>{seg.value}</span>
        ),
      )}
    </p>
  );
}
