"use client";

import { CreateWorkspaceModal } from "@/features/workspaces/components/create-workspace-modal";
import { CreateDmModal } from "@/features/direct-messages/components/create-dm-modal";
import { useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";

const subscribeNoop = () => () => {};

export function Modals() {
  // false on the server and during hydration, true once mounted on the client.
  const mounted = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  );
  const pathname = usePathname();

  if (!mounted) return null;

  const isWorkspaceRoute = pathname.startsWith("/workspaces/");

  return (
    <>
      <CreateWorkspaceModal />
      {isWorkspaceRoute ? <CreateDmModal /> : null}
    </>
  );
}
