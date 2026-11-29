"use client";

import { useQuery } from "convex/react";
import { Loader } from "lucide-react";
import { api } from "../../../../../convex/_generated/api";
import { useWorkspaceId } from "@/hooks/use-workspace-id";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SchoolSettingsForm } from "@/features/admin/components/school-settings-form";
import { InstructorsPanel } from "@/features/admin/components/instructors-panel";
import { CohortsPanel } from "@/features/admin/components/cohorts-panel";

export default function AdminPage() {
  const workspaceId = useWorkspaceId();
  const me = useQuery(api.members.current, { workspaceId });

  if (me === undefined) {
    return <div className="h-full flex items-center justify-center"><Loader className="size-5 animate-spin text-muted-foreground" /></div>;
  }
  if (me?.role !== "admin") {
    return <div className="h-full flex items-center justify-center text-sm text-muted-foreground">Admins only.</div>;
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="p-6">
        <h1 className="text-2xl font-bold mb-4">School admin</h1>
        <Tabs defaultValue="classes">
          <TabsList>
            <TabsTrigger value="classes">Classes</TabsTrigger>
            <TabsTrigger value="instructors">Instructors</TabsTrigger>
            <TabsTrigger value="settings">School settings</TabsTrigger>
          </TabsList>
          <TabsContent value="classes" className="pt-4"><CohortsPanel workspaceId={workspaceId} /></TabsContent>
          <TabsContent value="instructors" className="pt-4"><InstructorsPanel workspaceId={workspaceId} /></TabsContent>
          <TabsContent value="settings" className="pt-4"><SchoolSettingsForm workspaceId={workspaceId} /></TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
