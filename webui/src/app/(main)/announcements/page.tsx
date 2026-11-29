"use client";

import { Megaphone } from "lucide-react";
import { AnnouncementBoard } from "@/components/announcement-board";
import { useCopy } from "@/lib/copy";

export default function UserAnnouncementsPage() {
  const { t } = useCopy();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Megaphone className="h-5 w-5" />
          {t("announcements.pageTitle")}
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          {t("announcements.pageDescription")}
        </p>
      </div>

      <AnnouncementBoard
        title={null}
        limit={200}
        collapseAfter={200}
        showEmptyState
      />
    </div>
  );
}
