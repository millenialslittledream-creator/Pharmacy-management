"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { removeTeammate, restoreTeammate } from "@/lib/actions/team";
import { errorMessage, unwrap } from "@/lib/action-result";

export function RemoveMemberButton({ profileId, name }: { profileId: string; name: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  function handleRemove() {
    startTransition(async () => {
      try {
        unwrap(await removeTeammate(profileId));
        toast.success(`${name} removed`);
        setOpen(false);
        router.refresh();
      } catch (err) {
        toast.error(errorMessage(err, "Couldn't remove this member"));
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="text-destructive">
          Remove
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remove {name}?</DialogTitle>
          <DialogDescription>
            They will lose access immediately and can&apos;t sign in. Bills they made and their past
            sales are kept. You can restore them later.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={handleRemove} disabled={isPending}>
            {isPending ? "Removing..." : "Remove member"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RestoreMemberButton({ profileId, name }: { profileId: string; name: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function handleRestore() {
    startTransition(async () => {
      try {
        unwrap(await restoreTeammate(profileId));
        toast.success(`${name} restored`);
        router.refresh();
      } catch (err) {
        toast.error(errorMessage(err, "Couldn't restore this member"));
      }
    });
  }

  return (
    <Button variant="outline" size="sm" onClick={handleRestore} disabled={isPending}>
      {isPending ? "Restoring..." : "Restore"}
    </Button>
  );
}
