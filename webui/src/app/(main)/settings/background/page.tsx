"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { PageLoading } from "@/components/layout/page-state";
import { useCopy } from "@/lib/copy";

export default function BackgroundSettingsRedirectPage() {
  const router = useRouter();
  const { t } = useCopy();

  useEffect(() => {
    router.replace("/settings/appearance");
  }, [router]);

  return <PageLoading message={t("appearance.loading")} />;
}
