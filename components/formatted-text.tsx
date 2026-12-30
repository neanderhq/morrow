import { textParts } from "@/lib/formatted-text";

export function FormattedText({ text }: { text: string }) {
  return <div className="grid min-w-0 gap-4 leading-7 text-muted-foreground [overflow-wrap:anywhere]">{textParts(text).map((part, index) =>
    "heading" in part ? <h3 key={index} className="pt-2 text-base font-semibold text-foreground">{part.heading}</h3>
      : "list" in part ? <ul key={index} className="grid list-disc gap-1 pl-5">{part.list.map((item, at) => <li key={at}>{item}</li>)}</ul>
      : <p key={index} className="whitespace-pre-wrap">{part.text}</p>)}</div>;
}
