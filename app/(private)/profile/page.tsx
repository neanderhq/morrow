import { redirect } from "next/navigation";

/** The page moved into the settings. Old links still lead there. */
export default function MovedPage() {
  redirect("/settings/profile");
}
