"use client";

import { useCallback, useEffect, useState } from "react";
import { BarChart3, Trophy, Film, Clock, Users, RefreshCw, Loader2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuthStore } from "@/store/auth";
import { useSystemStore } from "@/store/system";
import { useI18n } from "@/lib/i18n";
import { api, type PlayRankGroupBy, type PlayRankRange, type PlayRankResponse, type PlayRankSortBy } from "@/lib/api";
import { PlayRankMediaLabel } from "@/components/play-rank-media-label";
import { PlayRankImage } from "@/components/play-rank-image";
import { PlayRankMetrics } from "@/components/play-rank-metrics";

const rankRanges: PlayRankRange[] = ["day", "week", "month", "all"];
// 三个榜单一次只看一个：剧集榜、电影榜、用户榜。单集明细不再在界面上展示。
type RankBoard = "series" | "movie" | "users";
const rankBoards: RankBoard[] = ["series", "movie", "users"];
const rankSorts: PlayRankSortBy[] = ["plays", "duration"];

function rangeHintKey(range: PlayRankRange): "playRank.dayHint" | "playRank.weekHint" | "playRank.monthHint" | "playRank.allHint" {
  if (range === "week") return "playRank.weekHint";
  if (range === "month") return "playRank.monthHint";
  if (range === "all") return "playRank.allHint";
  return "playRank.dayHint";
}

function formatDay(unix: number): string {
  if (!unix || unix <= 0) return "-";
  return new Date(unix * 1000).toLocaleDateString();
}

export default function PlayRankPage() {
  const { t } = useI18n();
  const { user } = useAuthStore();
  const { info: systemInfo } = useSystemStore();
  const isAdmin = user?.role === 0;

  const [range, setRange] = useState<PlayRankRange>("day");
  const [board, setBoard] = useState<RankBoard>("series");
  // 用户榜不依赖媒体分组，沿用剧集口径请求即可，切到用户榜不会多打一次接口。
  const groupBy: PlayRankGroupBy = board === "movie" ? "movie" : "series";
  const [sortBy, setSortBy] = useState<PlayRankSortBy>("plays");
  const [data, setData] = useState<PlayRankResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 排行榜入口由后台开关控制：总开关关闭时任何人都不看，普通用户开关关闭时
  // 只有管理员还能预览（管理后台另有完整榜单页）。
  const playRankEnabled = systemInfo?.features?.play_rank !== false;
  const userVisible = systemInfo?.features?.play_rank_user !== false;
  const canView = playRankEnabled && (userVisible || isAdmin);

  const formatDuration = (seconds: number) => {
    const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
    const hours = Math.floor(total / 3600);
    const minutes = Math.round((total % 3600) / 60);
    if (hours > 0) return t("playRank.unitHours", { value: hours });
    return t("playRank.unitMinutes", { value: total > 0 ? Math.max(1, minutes) : 0 });
  };

  const load = useCallback(async (target: PlayRankRange, group: PlayRankGroupBy, sort: PlayRankSortBy, force = false) => {
    if (force) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await api.getPlayRank(target, { groupBy: group, sortBy: sort, refresh: force });
      if (res.success && res.data) {
        setData(res.data);
      } else {
        setError(res.message || t("playRank.empty"));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.networkError"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [t]);

  useEffect(() => {
    if (!canView) return;
    void load(range, groupBy, sortBy);
  }, [canView, load, range, groupBy, sortBy]);

  const handleRefresh = () => {
    if (refreshing) return;
    void load(range, groupBy, sortBy, true);
  };

  if (!canView) {
    return (
      <div>
        <Card className="border-border/60">
          <CardContent className="flex min-h-[320px] flex-col items-center justify-center gap-3 p-8 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
              <BarChart3 className="h-7 w-7" />
            </div>
            <h1 className="text-xl font-semibold">
              {playRankEnabled ? t("playRank.userVisibleOff") : t("playRank.disabled")}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">{t("playRank.emptyHint")}</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const summary = data?.summary;
  const recorded = data?.recorded;
  const media = data?.media || [];
  const users = data?.users || [];
  // 当前窗口没数据、但系统里其实存着历史时，别简单显示"暂无数据"——那会让
  // 运营以为系统没记录。提示往回切窗口。
  const emptyHint =
    range !== "all" && (recorded?.total ?? 0) > 0 ? t("playRank.emptyHintSwitchRange") : t("playRank.emptyHint");

  return (
    <div className="space-y-6">
      <Card className="border-border/60">
        <CardContent className="flex flex-col gap-4 p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <BarChart3 className="h-6 w-6" />
              </div>
              <div>
                <h1 className="text-xl font-semibold">{t("playRank.title")}</h1>
                <p className="mt-0.5 text-sm text-muted-foreground">{t("playRank.description")}</p>
              </div>
            </div>
            <Button variant="secondary" size="sm" onClick={handleRefresh} disabled={refreshing || loading}>
              {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              {t("playRank.refresh")}
            </Button>
          </div>

          <div className="flex flex-wrap gap-2">
            {rankRanges.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setRange(item)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  range === item
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                }`}
              >
                {item === "day"
                  ? t("playRank.day")
                  : item === "week"
                    ? t("playRank.week")
                    : item === "month"
                      ? t("playRank.month")
                      : t("playRank.all")}
              </button>
            ))}
            <span className="self-center text-xs text-muted-foreground">{t(rangeHintKey(range))}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {rankBoards.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setBoard(item)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  board === item
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                }`}
              >
                {item === "series" ? t("playRank.boardSeries") : item === "movie" ? t("playRank.boardMovie") : t("playRank.boardUsers")}
              </button>
            ))}
            <span className="self-center text-xs text-muted-foreground">
              {board === "series" ? t("playRank.boardSeriesHint") : board === "movie" ? t("playRank.boardMovieHint") : t("playRank.boardUsersHint")}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">{t("playRank.sortBy")}</span>
            {rankSorts.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setSortBy(item)}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition-colors ${
                  sortBy === item
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                }`}
              >
                {item === "plays" ? t("playRank.sortPlays") : t("playRank.sortDuration")}
              </button>
            ))}
            <span className="self-center text-xs text-muted-foreground">
              {sortBy === "plays" ? t("playRank.sortPlaysHint") : t("playRank.sortDurationHint")}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <SummaryCard icon={Trophy} label={t("playRank.summaryPlays")} value={summary?.plays ?? 0} />
            <SummaryCard icon={Clock} label={t("playRank.summaryDuration")} value={formatDuration(summary?.duration ?? 0)} />
            <SummaryCard icon={Users} label={t("playRank.summaryViewers")} value={summary?.viewers ?? 0} />
            <SummaryCard icon={Film} label={t("playRank.summaryItems")} value={summary?.items ?? 0} />
          </div>

          {recorded && recorded.total > 0 ? (
            <p className="text-xs text-muted-foreground">
              {t("playRank.recorded", { total: recorded.total })}
              {recorded.earliest > 0
                ? ` · ${t("playRank.recordedSince", { date: formatDay(recorded.earliest) })}`
                : ""}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {loading && !data ? (
        <Card className="border-border/60">
          <CardContent className="flex min-h-[200px] items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </CardContent>
        </Card>
      ) : error ? (
        <Card className="border-border/60">
          <CardContent className="flex min-h-[200px] flex-col items-center justify-center gap-3 text-center">
            <p className="text-sm text-muted-foreground">{error}</p>
            <Button variant="secondary" size="sm" onClick={() => void load(range, groupBy, sortBy)}>
              {t("common.retry")}
            </Button>
          </CardContent>
        </Card>
      ) : board === "users" ? (
        <RankCard
            title={t("playRank.userTitle")}
            empty={users.length === 0}
            emptyHint={emptyHint}
            header={[
              { label: t("playRank.rank") },
              { label: t("playRank.user") },
              { label: t("playRank.plays"), active: sortBy === "plays" },
              { label: t("playRank.duration"), active: sortBy === "duration" },
            ]}
          >
            {users.map((item, index) => (
              <div key={`${item.user_name}-${index}`} className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-center gap-x-2 gap-y-1 border-b border-border/50 px-3 py-2.5 last:border-0 sm:flex sm:gap-3">
                <span className="w-6 shrink-0 text-center text-sm font-semibold text-muted-foreground">{index + 1}</span>
                <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
                  <PlayRankImage src={item.avatar_url} kind="avatar" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{item.user_name || t("playRank.unknown")}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {t("playRank.titles")} {item.items}
                    </p>
                  </div>
                </div>
                <PlayRankMetrics plays={item.plays} duration={formatDuration(item.duration)} sortBy={sortBy} />
              </div>
            ))}
          </RankCard>
      ) : (
        <RankCard
            title={board === "movie" ? t("playRank.mediaTitleMovie") : t("playRank.mediaTitleSeries")}
            empty={media.length === 0}
            emptyHint={emptyHint}
            header={[
              { label: t("playRank.rank") },
              { label: t("playRank.media") },
              { label: t("playRank.plays"), active: sortBy === "plays" },
              { label: t("playRank.duration"), active: sortBy === "duration" },
            ]}
          >
            {media.map((item, index) => (
              <div key={`${item.item_id || item.title}-${index}`} className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-center gap-x-2 gap-y-1 border-b border-border/50 px-3 py-2.5 last:border-0 sm:flex sm:gap-3">
                <span className="w-6 shrink-0 text-center text-sm font-semibold text-muted-foreground">{index + 1}</span>
                <PlayRankMediaLabel item={item} groupBy={groupBy} showViewers />
                <PlayRankMetrics plays={item.plays} duration={formatDuration(item.duration)} sortBy={sortBy} />
              </div>
            ))}
          </RankCard>
      )}
    </div>
  );
}

function SummaryCard({ icon: Icon, label, value }: { icon: typeof Trophy; label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-border/60 bg-muted/20 px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="h-3.5 w-3.5" />
        {label}
      </div>
      <p className="mt-1 truncate text-lg font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function RankCard({
  title,
  header,
  empty,
  emptyHint,
  children,
}: {
  title: string;
  // active 标出当前排序指标：两列数字并排时，不标出来就看不出这一屏照哪列排。
  header: { label: string; active?: boolean }[];
  empty: boolean;
  emptyHint: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="border-border/60">
      <CardContent className="p-0">
        <div className="flex items-center gap-2 border-b border-border/60 px-4 py-3">
          <Trophy className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">{title}</h2>
          {empty && <Badge variant="secondary" className="ml-auto text-xs">0</Badge>}
        </div>
        <div className="hidden items-center gap-3 px-3 py-2 text-xs font-medium text-muted-foreground sm:flex">
          <span className="w-6 shrink-0 text-center">{header[0]?.label}</span>
          <span className="min-w-0 flex-1">{header[1]?.label}</span>
          <span className={`w-12 shrink-0 text-right ${header[2]?.active ? "text-foreground" : ""}`}>{header[2]?.label}</span>
          <span className={`w-20 shrink-0 text-right ${header[3]?.active ? "text-foreground" : ""}`}>{header[3]?.label}</span>
        </div>
        {empty ? (
          <div className="flex min-h-[120px] flex-col items-center justify-center gap-1 px-4 py-6 text-center">
            <p className="text-sm text-muted-foreground">{emptyHint}</p>
          </div>
        ) : (
          children
        )}
      </CardContent>
    </Card>
  );
}
