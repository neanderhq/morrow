import { PageHeading } from "@/components/app-shell";
import { redirect } from "next/navigation";
import { getMember } from "../../../server/access";
import { AuditLog } from "../../../components/audit-log";

export default async function AuditPage() {
  const member = await getMember();
  if (!member) redirect("/login");
  if (member.role !== "admin") redirect("/dashboard");

  return <>
    <PageHeading title="Audit" description="Workspace activity, with the actor, affected record, and time." />
      <div className="at-pack at-light"><AuditLog /></div>
    </>;
}

export const metadata = { title: "Audit" };
