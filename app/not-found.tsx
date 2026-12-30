import { MissingPage } from "@/components/missing-page";

export default function NotFound() {
  return <main><MissingPage href="/careers" label="See open positions" /></main>;
}

export const metadata = { title: "Page not found" };
