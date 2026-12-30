import { redirect } from "next/navigation";
import { getMember } from "./access";

/** For pages only admins may open. Everyone else lands on a page of their own. */
export async function requireAdmin() {
  const member = await getMember();
  if (!member) redirect("/login");
  if (member.role !== "admin") redirect("/settings/profile");
  return member;
}
