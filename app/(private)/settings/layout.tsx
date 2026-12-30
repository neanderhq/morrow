import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { PageHeading } from "@/components/app-shell";
import { PagePart } from "@/components/page-loads";
import { SettingsNav } from "@/components/settings-parts";
import { getMember } from "../../../server/access";

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const member = await getMember();
  if (!member) redirect("/login");
  return <>
    <PageHeading title="Settings" />
    <div className="flex min-w-0 flex-col gap-6 min-[1101px]:flex-row min-[1101px]:gap-8"><SettingsNav admin={member.role === "admin"} /><PagePart part="section">{children}</PagePart></div>
  </>;
}
