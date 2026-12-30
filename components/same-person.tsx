import Link from "next/link";
import { LocalTime } from "@/components/local-time";

export function SamePerson({ people }: { people: { id: string; name: string; createdAt: Date }[] }) {
  return <ul className="grid gap-1">{people.map((person) => <li key={person.id}><Link href={`/candidates/${person.id}`} className="underline underline-offset-4">{person.name}</Link>, <span className="text-muted-foreground">first applied <LocalTime value={person.createdAt} day /></span></li>)}</ul>;
}
