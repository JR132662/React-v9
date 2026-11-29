"use client";
import { UserButton } from "@/features/auth/components/user-button";
import { Bell, CalendarDays, Home, MessagesSquare, MoreHorizontal, ShieldCheck } from "lucide-react";
import WorkspaceSwitcher from "./workspace-switcher";
import SideBarButton from "./sidebar-button";
import { usePathname } from "next/navigation";
import { useWorkspaceId } from "@/hooks/use-workspace-id";
import { useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";

const Sidebar = () => {
  const pathname = usePathname();
  const workspaceId = useWorkspaceId();

  const unreadAlerts = useQuery(api.notifications.countUnreadByWorkspace, { workspaceId });
  const me = useQuery(api.members.current, { workspaceId });

  const base = `/workspaces/${workspaceId}`;

  return (
    <aside className="w-17.5 h-full bg-sidebar flex flex-col items-center gap-y-4 pt-2.25 pb-4">
      <WorkspaceSwitcher />

      <SideBarButton icon={Home} label="home" href={base} isActive={pathname === base} />

      <SideBarButton
        icon={CalendarDays}
        label="Schedule"
        href={`${base}/schedule`}
        isActive={pathname.startsWith(`${base}/schedule`)}
      />

      <SideBarButton
        icon={MessagesSquare}
        label="DM's"
        href={`${base}/dms`}
        isActive={pathname.startsWith(`${base}/dms`)}
      />

      <SideBarButton
        icon={Bell}
        label="alerts"
        href={`${base}/activity`}
        isActive={pathname.startsWith(`${base}/activity`)}
        badgeCount={unreadAlerts ?? 0}
      />

      {me?.role === "admin" ? (
        <SideBarButton
          icon={ShieldCheck}
          label="Admin"
          href={`${base}/admin`}
          isActive={pathname.startsWith(`${base}/admin`)}
        />
      ) : null}

      <SideBarButton
        icon={MoreHorizontal}
        label="more"
        href={`${base}/more`}
        isActive={pathname.startsWith(`${base}/more`)}
      />

      <div className="flex flex-col items-center justify-center gap-y-1 mt-auto">
        <UserButton />
      </div>
    </aside>
  );
};

export default Sidebar;
