import Link from "next/link";
import { requireRole, TEACHERS } from "@/live/lib/session";
import { PageHeader } from "@/live/components/ui";
import { BoardGames } from "@/live/components/board/BoardGames";

export const metadata = { title: "Board games" };

/** Team games played at the interactive panel: no phones, no join codes. */
export default async function BoardGamesPage() {
  const { sb } = await requireRole(TEACHERS);
  const { data } = await sb.from("activities").select("id,title,lessons(title),questions(count)")
    .in("kind", ["quiz", "multiple_choice"]).order("updated_at", { ascending: false }).limit(200);
  return (
    <div className="page max-w-5xl">
      <PageHeader eyebrow="Live lessons" title="Board games"
        subtitle="14 team games for the interactive panel: tug of war, arm wrestle, penalty shootout, car race, boxing, balloon pop, tower build, king of the hill, territory, bomb defuse and more. Students come to the board in teams; no phones or join codes."
        actions={<Link href="/live/teacher/challenge" className="btn btn-secondary no-underline">Quiz games on phones</Link>} />
      <BoardGames activities={(data ?? []) as never} />
    </div>
  );
}
