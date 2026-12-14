import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { getInvoiceDetail } from "@/lib/actions/billing";

type History = Awaited<ReturnType<typeof getInvoiceDetail>>["history"];

// Who changed this checkout, when, and what — newest first. Not printed.
export function EditHistory({ history }: { history: History }) {
  if (history.length === 0) return null;

  return (
    <Card className="mx-auto w-full max-w-2xl print:hidden">
      <CardHeader>
        <CardTitle className="text-base">Edit history</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {history.map((entry) => (
          <div key={entry.id} className="border-b pb-3 text-sm last:border-0 last:pb-0">
            <p className="font-medium">
              {(entry.editor as unknown as { full_name: string } | null)?.full_name ?? "—"}
              <span className="ml-2 font-normal text-muted-foreground">
                {new Date(entry.created_at).toLocaleString()}
              </span>
            </p>
            <ul className="mt-1 space-y-0.5 text-muted-foreground">
              {entry.changes.map((change) => (
                <li key={change}>{change}</li>
              ))}
            </ul>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
