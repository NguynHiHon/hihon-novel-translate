import { route, oid } from "@/server/lib/http";
import { shelfCtx } from "@/server/lib/shelf";
import { getNovel } from "@/server/services/novels";

type P = { shelfId: string; novelId: string };

/** Everything the translator prompt needs for chapter N: style, glossary, characters, last 5 active summaries. */
export const GET = route<P>(async (req, { shelfId, novelId }) => {
  const { u } = await shelfCtx(shelfId);
  const nid = oid(novelId);
  const n = Number(req.nextUrl.searchParams.get("chapter") ?? "0");
  const [novel, glossary, characters, summaries] = await Promise.all([
    getNovel(u, nid),
    u.glossary.find({ novelId: nid }, { projection: { term: 1, translation: 1 } }).limit(2000).toArray(),
    u.characters.find({ novelId: nid }).limit(300).toArray(),
    u.summaries.find({ novelId: nid, status: "active", chapterNumber: { $lt: n, $gte: n - 5 } }).sort({ chapterNumber: 1 }).toArray(),
  ]);
  return {
    novel: { title: novel.title, sourceLang: novel.sourceLang, targetLang: novel.targetLang, translationStyle: novel.translationStyle },
    glossary: glossary.map((g) => ({ term: g.term, translation: g.translation })),
    characters: characters.map((c) => ({ originalName: c.originalName, translatedName: c.translatedName, aliases: c.aliases, gender: c.gender, pronouns: c.pronouns, relationships: c.relationships, description: c.description })),
    summaries: summaries.map((s) => ({ chapterNumber: s.chapterNumber, content: s.content })),
  };
});
