import { PageHeading } from "@/components/app-shell";
import { CandidatesList } from "../../../components/candidates-list";

export default function CandidatesPage() {
  return <>
    <PageHeading title="Candidates" description="Search candidates from applications you can access." />
    <div className="grid gap-6">
    <CandidatesList />
  </div></>;
}

export const metadata = { title: "Candidates" };
