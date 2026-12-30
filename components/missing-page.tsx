import Link from "next/link";
import { Button } from "@/components/ui/button";

export function MissingPage({ href, label }: { href: string; label: string }) {
  return <div className="grid min-h-[60vh] content-center justify-items-center gap-2 px-5 text-center">
    <h1 className="text-2xl font-semibold">This page is not here</h1>
    <p className="max-w-md text-muted-foreground">The link may be old, or it leads to something you cannot open.</p>
    <Button asChild className="mt-3"><Link href={href}>{label}</Link></Button>
  </div>;
}
