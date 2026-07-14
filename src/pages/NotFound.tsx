import { ArrowLeft, Search } from "lucide-react";
import { Link } from "react-router-dom";

export default function NotFoundPage() {
  return (
    <div className="min-h-[70dvh] px-6 py-16 flex items-center justify-center">
      <div className="max-w-md text-center">
        <div className="mx-auto mb-5 size-10 rounded-lg border border-border bg-card flex items-center justify-center text-muted-foreground"><Search size={17} /></div>
        <p className="text-xs text-muted-foreground mb-2">404</p>
        <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
        <p className="text-sm text-muted-foreground mt-2 text-pretty">This route does not exist in ZoOps. Return to the Command Center to continue.</p>
        <Link to="/" className="mt-5 inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"><ArrowLeft size={13} /> Command Center</Link>
      </div>
    </div>
  );
}
