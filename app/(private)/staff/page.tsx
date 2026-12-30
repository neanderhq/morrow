import { PageHeading } from "@/components/app-shell";
import { redirect } from "next/navigation";
import { getMember } from "../../../server/access";
import { StaffManager } from "../../../components/staff-manager";

export default async function StaffPage() {
  const member = await getMember();
  if (!member) redirect("/login");
  if (member.role !== "admin") redirect("/dashboard");
  return <>
    <PageHeading title="Staff" description="Invite people, update their access, and keep your workspace secure." />
    <div className="grid gap-6"><StaffManager /></div></>;
}

export const metadata = { title: "Staff" };
