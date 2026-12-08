import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { PublicHeader, EdoFooter } from "../components/Layout";
import { BlockRenderer, LiveStats, PageBlock } from "../components/PageBlocks";
import { api } from "../lib/api";

export default function PublicPage({ forcedSlug }: { forcedSlug?: string }) {
  const { slug } = useParams();
  const resolvedSlug = forcedSlug || (slug ? `/${slug}` : "/");
  const [page, setPage] = useState<{ title: string; seo_title?: string; blocks: PageBlock[] } | null>(null);
  const [stats, setStats] = useState<LiveStats>({ total_orgs: 2, total_policies: 1, avg_score: 76 });
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    setNotFound(false);
    api
      .get("/api/pages/by-slug", { params: { slug: resolvedSlug } })
      .then((res) => {
        setPage(res.data);
        if (res.data.seo_title) document.title = res.data.seo_title;
      })
      .catch(() => setNotFound(true));

    api.get("/api/pages/stats").then((res) => setStats(res.data)).catch(() => {});
  }, [resolvedSlug]);

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FFF9]">
      <PublicHeader />
      <main className="flex-1">
        {notFound ? (
          <div className="mx-auto max-w-2xl px-6 py-24 text-center">
            <h1 className="font-display text-2xl font-bold text-[#0A2E1A]">Page Not Found</h1>
            <p className="mt-2 text-sm text-[#3B5E4A]">
              This public page has not been published yet in the MCDE Page Builder.
            </p>
          </div>
        ) : (
          (page?.blocks || []).map((block) => <BlockRenderer key={block.id} block={block} stats={stats} />)
        )}
      </main>
      <EdoFooter />
    </div>
  );
}
