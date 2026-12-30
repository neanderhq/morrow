import { PageSkeleton, Shimmer } from "./motion";

export function CollectionLoading({ label }: { label: string }) {
  return <PageSkeleton label={label}>
    <div className="grid gap-3">
      {[1,2,3].map(row => <div key={row} className="grid gap-3 rounded-xl border p-5">
        <Shimmer className="h-4 w-1/3 rounded bg-muted" />
        <Shimmer className="h-3 w-2/3 rounded bg-muted" />
      </div>)}
    </div>
  </PageSkeleton>;
}
