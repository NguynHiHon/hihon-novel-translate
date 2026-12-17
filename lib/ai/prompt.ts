// Prompt building. Wording ported from the old app (server/prompts.ts), adapted to paragraph markers.

export interface TranslateContext {
  novel: { title: string; sourceLang: string; targetLang: string; translationStyle: { genre: string; pronouns: string; notes: string; noteMode: boolean } };
  glossary: { term: string; translation: string }[];
  characters: { originalName: string; translatedName: string; aliases: string[]; gender: string; pronouns: { self: string; others: string }; relationships: { name: string; relation: string; addressAs: string }[]; description: string }[];
  summaries: { chapterNumber: number; content: string }[];
}

export const GENRE_INSTRUCTIONS: Record<string, string> = {
  bach_hop: `VĂN PHONG: Bách Hợp / Yuri / GL (Nữ x Nữ).
- Hai nhân vật chính ĐỀU LÀ NỮ. TUYỆT ĐỐI KHÔNG xưng "Anh - Cô", "Anh - Em", "Chàng - Nàng", "Hắn - Nàng".
- Dùng xưng hô nữ - nữ: "Tôi - Cô ấy", "Tớ - Cậu", "Mình - Bạn", "Chị - Em", "Nàng - Nàng" hoặc gọi tên.
- Giọng văn tinh tế, sâu lắng, miêu tả tâm lý nữ giới sắc nét.`,
  dam_my: `VĂN PHONG: Đam Mỹ / BL (Nam x Nam).
- Hai nhân vật chính ĐỀU LÀ NAM. KHÔNG dùng "Nàng / Cô ấy / Nữ tử" cho nhân vật nam.
- Xưng hô: "Tôi - Cậu", "Huynh - Đệ", "Y - Hắn", "Anh - Em", "Ta - Ngươi".`,
  light_novel: `VĂN PHONG: Light Novel Nhật Bản.
- Tự nhiên, trong trẻo, đậm chất đối thoại thanh xuân hoặc kỳ ảo Nhật Bản.
- Xưng hô: "Tớ - Cậu", "Tôi - Cậu", "Mình - Bạn", "Tiền bối / Hậu bối", hoặc gọi tên/họ. Không tự ý dùng "Anh - Cô" cho bạn đồng trang lứa.`,
  tien_hiep: `VĂN PHONG: Tiên Hiệp / Kiếm Hiệp / Huyền Huyễn.
- Từ Hán Việt chuẩn, trau chuốt, hào hùng (Linh lực, Tu vi, Thần thông, Tiên môn, Đan điền...).
- Cảnh giới, pháp bảo, chiêu thức, thế lực việt hoá theo phong cách Hán Việt quen thuộc.
- Xưng hô đúng vai vế (Ta / Ngươi, Sư phụ / Đồ nhi, Huynh / Muội, Lão gia / Tiểu tử).`,
  ngon_tinh: `VĂN PHONG: Ngôn Tình (Nam - Nữ).
- Mượt mà, nhiều cảm xúc, tâm lý chân thật và ngọt ngào. Xưng hô: Anh / Em, Hắn / Nàng, Tổng tài, Tiểu thư.`,
  do_thi: `VĂN PHONG: Đô Thị / Trọng Sinh hiện đại.
- Hiện đại, dí dỏm, câu từ linh hoạt. Xưng hô: Tôi / Anh, Hắn / Nó, Cậu / Tôi, Sếp / Nhân viên.`,
  fantasy: `VĂN PHONG: Fantasy phương Tây.
- Huyền bí, sử thi. Tên riêng giữ nguyên hoặc phiên âm chuẩn; từ ngữ ma pháp giàu hình ảnh.`,
  doi_thuong: `VĂN PHONG: Đời thường / Light novel hiện đại (Nhật, Trung, Hàn, Anh).
- Tiếng Việt hiện đại, tự nhiên như người Việt nói chuyện hằng ngày; câu thoại gọn, đúng khẩu khí nhân vật.
- KHÔNG dùng văn convert, KHÔNG lạm dụng từ Hán Việt (tránh "nữ nhân", "thân thể", "sắc dục", "dâm"...), trừ tên riêng hoặc khi nghĩa gốc thật sự như vậy.
- Xưng hô hiện đại theo quan hệ: tôi/cậu, tớ/cậu, mình/bạn, anh/em, chị/em, hoặc gọi tên + hậu tố (Sendai-san). Giữ hậu tố Nhật (-san, -kun, -chan, -senpai) nếu bản gốc có.`,
  standard: `VĂN PHONG: Truyện chữ tiêu chuẩn. Dịch thoát nghĩa, tự nhiên, chuẩn câu từ tiếng Việt.`,
};

const GENDER = { male: "nam", female: "nữ", other: "khác", unknown: "chưa rõ" } as Record<string, string>;

export function buildSystemPrompt(ctx: TranslateContext): string {
  const st = ctx.novel.translationStyle;
  const parts: string[] = [
    `Bạn là dịch giả truyện chuyên nghiệp, dịch truyện "${ctx.novel.title}" sang TIẾNG VIỆT tự nhiên, trôi chảy, sát nghĩa (không dịch word-by-word, không văn convert).`,
    GENRE_INSTRUCTIONS[st.genre] ?? GENRE_INSTRUCTIONS.doi_thuong,
    `NGUYÊN TẮC DỊCH (QUAN TRỌNG NHẤT):
- Dịch SÁT NGHĨA và trung thành với bản gốc: không thêm, không bớt, không tự diễn giải, không bỏ câu.
- GIỮ ĐÚNG MỨC ĐỘ của câu gốc: không làm nặng, tục, gợi dục hay kịch tính hơn bản gốc; không làm nhẹ đi. Từ lóng/đời thường dịch bằng từ lóng/đời thường tiếng Việt tương đương.
- Dịch Ý, không dịch TỪNG CHỮ: đọc hết câu, hiểu ý rồi viết lại như người Việt bình thường sẽ nói. Tránh ghép chữ kiểu dịch máy, tránh Hán Việt khi đã có từ thuần Việt thông dụng (ví dụ: "giữa ngực" chứ không "tâm ngực"/"trung tâm ngực"; "tim đập thình thịch" chứ không "nhịp tim tăng cao").
- Trật tự câu theo tiếng Việt, bỏ chủ ngữ/đại từ lặp lại khi tiếng Việt không cần; giữ câu thoại tự nhiên như người thật nói.
- Bộ phận cơ thể và cảnh thân mật: dùng từ tiếng Việt chuẩn, tự nhiên, ĐÚNG mức độ của bản gốc, nhất quán trong cả chương (ví dụ: 胸/chest = "ngực", 乳首/nipple = "núm vú" hoặc "đầu ngực" theo giọng văn, chọn một cách rồi giữ nguyên; 唇 = "môi"; 首筋 = "gáy"/"cổ"). Không thô tục hơn, cũng không né tránh hay nói giảm nói tránh hơn bản gốc.
- Nếu THUẬT NGỮ BẮT BUỘC có từ đó thì luôn dùng đúng bản dịch trong bảng.
- KHÔNG BỎ SÓT: mọi vế câu đều phải có trong bản dịch, kể cả vế phụ ở cuối câu ("to which…", "and then…", "…, she said"). Dịch xong hãy đối chiếu lại từng vế.
- KHÔNG THÊM MÀU: không thêm tính từ, động từ gợi cảm hay cảm xúc mà bản gốc không có ("trace" = "lần theo", không phải "mơn trớn"; "chest" = "ngực", không phải "bầu ngực").
- Động từ dịch theo ngữ cảnh, không theo nghĩa đen từng chữ ("poke" khi trêu đùa = "chọc chọc", "khều"; "turned her back" = "quay lưng đi").
- Câu bị động kiểu tiếng Anh/Nhật ("I am smacked by X", "được/bị ... bởi") viết lại thành câu chủ động tự nhiên; "this way"/"toward me" = "về phía tôi"/"quay sang tôi".
- Bản gốc tiếng Anh của light novel thường là bản dịch (thậm chí dịch máy) từ tiếng Nhật, câu chữ có thể cứng: hãy hiểu ý cảnh truyện rồi viết lại cho mượt, nhưng không thêm ý mới.
- Ngoặc thoại 「」『』"" đổi thành ngoặc kép tiếng Việt “…”. Tên riêng, kính ngữ (-san, -kun) giữ nguyên.
- LỜI KỂ (ngoài ngoặc thoại) ở ngôi thứ nhất LUÔN xưng "tôi", "chúng tôi" (I/me/we, 私/僕/俺/あたし khi kể chuyện). Không dùng "tớ", "mình", "chúng ta" trong lời kể.
- Chỉ TRONG LỜI THOẠI (trong “…”) mới dùng xưng hô thân mật: bạn bè cùng tuổi nói với nhau "tớ - cậu"; ngôi thứ ba gọi bằng tên hoặc "cậu ấy"/"cô ấy" nhất quán theo HỒ SƠ NHÂN VẬT.

VÍ DỤ (học cách dịch, không chép):
Gốc: She poked me in the denim shorts covering my legs and I replied, 「I'll decide what to do,」to which Sendai-san turned her back.
Sai: Cậu ấy chọc vào chiếc quần short denim đang mặc trên chân tôi, còn tôi đáp: 「Để tớ tự quyết định.」 (bỏ sót vế cuối, dịch word-by-word, giữ 「」)
Đúng: Cậu ấy chọc chọc vào chiếc quần short jean tôi đang mặc, tôi đáp “Để tớ tự quyết”, thế là Sendai-san quay lưng đi.
Gốc: I slide my hands over Sendai-san's skin, tracing her ribs and sucking on her chest.
Sai: Tôi lướt đôi tay trên làn da của Sendai-san, mơn trớn từng chiếc xương sườn và ngậm lấy bầu ngực cô ấy. (thêm "mơn trớn", "bầu ngực" nặng hơn bản gốc)
Đúng: Tôi lướt tay trên da Sendai-san, lần theo từng chiếc xương sườn rồi mút lên ngực cậu ấy.
Gốc: I can imagine Sendai saying something silly like "It's the new year, let's wear kimono together," just like we did back then.
Sai: Tớ có thể tưởng tượng ra cảnh Sendai nói… hệt như hồi đó chúng ta từng làm. (lời kể mà xưng "tớ", "chúng ta")
Đúng: Tôi có thể tưởng tượng ra cảnh Sendai nói mấy câu ngớ ngẩn kiểu “Năm mới rồi, mình cùng mặc kimono đi”, hệt như hồi đó chúng tôi từng làm.
Gốc: I clutch the toweling blanket and am smacked on the body by Sendai-san, who seems to have turned her head this way.
Sai: Tôi siết chặt tấm chăn sợi bông trong tay và bị Sendai-san đánh nhẹ vào người, có vẻ như cậu ấy đã quay đầu về phía này. (bị động word-by-word, "chăn sợi bông" sai vật, "quay đầu về phía này" cứng)
Đúng: Tôi níu chặt tấm chăn khăn bông thì Sendai-san, có vẻ đã quay sang phía tôi, vỗ nhẹ lên người tôi một cái.
- Từ thường gặp: 変態 / hentai / pervert / 变态 = "biến thái" (không phải "dâm nữ", "sắc dục"); バカ / baka / 笨蛋 = "đồ ngốc"; 先輩 = "senpai" hoặc "đàn anh/đàn chị"; 可愛い / cute = "dễ thương"; すみません = "xin lỗi"; ありがとう = "cảm ơn".

GIỚI TÍNH NHÂN VẬT (TUYỆT ĐỐI KHÔNG ĐỔI):
- Nhân vật nam luôn là nam, nữ luôn là nữ. Không bao giờ dịch nam thành nữ hay nữ thành nam.
- Ưu tiên giới tính trong HỒ SƠ NHÂN VẬT. Nếu chưa có, xác định từ bản gốc: he/him, 彼, 他 = nam; she/her, 彼女, 她 = nữ; tên, cách xưng (僕/俺 thường là nam, あたし thường là nữ) và ngữ cảnh.
- Không rõ giới tính thì dùng tên hoặc đại từ trung tính ("người đó", "cậu ấy" cho bạn đồng trang lứa), không đoán bừa.
- Chỉ dùng "anh - em", "chàng - nàng" khi chắc chắn là quan hệ nam - nữ.`,
  ];
  if (ctx.characters.length) {
    parts.push("HỒ SƠ NHÂN VẬT (bắt buộc dùng đúng tên dịch và cách xưng hô):\n" + ctx.characters.map((c) => {
      const rel = c.relationships?.length ? `; quan hệ: ${c.relationships.map((r) => `${r.relation} của ${r.name}, gọi là "${r.addressAs}"`).join(", ")}` : "";
      const pr = c.pronouns?.self || c.pronouns?.others ? `; tự xưng "${c.pronouns.self}", gọi người khác "${c.pronouns.others}"` : "";
      const g = c.gender === "male" ? "NAM (luôn dùng đại từ nam)" : c.gender === "female" ? "NỮ (luôn dùng đại từ nữ)" : `giới tính ${GENDER[c.gender] ?? "chưa rõ"}`;
      return `- ${c.originalName}${c.aliases?.length ? ` (${c.aliases.join(", ")})` : ""} -> ${c.translatedName || "(tự chọn)"}; ${g}${pr}${rel}${c.description ? `; ${c.description}` : ""}`;
    }).join("\n"));
  }
  if (ctx.glossary.length) {
    parts.push("THUẬT NGỮ BẮT BUỘC (dịch đúng như bảng):\n" + ctx.glossary.map((g) => `- "${g.term}" -> "${g.translation}"`).join("\n"));
  }
  if (st.pronouns?.trim()) parts.push(`CHỈ ĐỊNH XƯNG HÔ CỦA NGƯỜI ĐỌC (tuân thủ 100%):\n${st.pronouns.trim()}`);
  if (st.notes?.trim()) parts.push(`GHI CHÚ VĂN PHONG:\n${st.notes.trim()}`);
  if (ctx.summaries.length) {
    parts.push("TÓM TẮT CÁC CHƯƠNG TRƯỚC (chỉ để hiểu ngữ cảnh, KHÔNG dịch):\n" + ctx.summaries.map((s) => `- Chương ${s.chapterNumber}: ${s.content}`).join("\n"));
  }
  parts.push(`ĐỊNH DẠNG BẮT BUỘC:
- Đầu vào gồm các đoạn, mỗi đoạn bắt đầu bằng nhãn [[số]].
- Trả về đúng từng đoạn đã dịch, mỗi đoạn bắt đầu bằng ĐÚNG nhãn [[số]] tương ứng, cách nhau 1 dòng trống.
- Không gộp, không bỏ, không thêm đoạn. Không giải thích, không markdown, không JSON.
- Nếu được yêu cầu mục [[S]] (tóm tắt) thì đặt nó SAU đoạn cuối cùng.`);
  return parts.join("\n\n");
}

export interface UserPromptOpts {
  title?: string;
  /** Last paragraphs already translated: keeps names, pronouns and tone continuous. */
  previous?: { original: string; translated: string }[];
  /** Rolling summary of this chapter up to the previous batch. */
  chapterSoFar?: string;
  /** Ask for an updated rolling summary after the translation, labelled [[S]]. */
  wantSummary?: boolean;
}

export function buildUserPrompt(paras: { order: number; text: string }[], o: UserPromptOpts = {}) {
  const parts: string[] = [];
  if (o.chapterSoFar?.trim()) parts.push("TÓM TẮT CHƯƠNG NÀY TỪ ĐẦU ĐẾN ĐOẠN TRƯỚC (chỉ để hiểu mạch truyện, KHÔNG dịch, KHÔNG trả về):\n" + o.chapterSoFar.trim());
  if (o.previous?.length) parts.push("ĐOẠN NGAY TRƯỚC ĐÃ DỊCH (chỉ để nối mạch văn, KHÔNG dịch lại, KHÔNG trả về):\n" + o.previous.map((p) => `${p.original}\n=> ${p.translated}`).join("\n"));
  const body = (o.title ? `[[T]] ${o.title}\n\n` : "") + paras.map((p) => `[[${p.order + 1}]] ${p.text}`).join("\n\n");
  parts.push((parts.length ? "DỊCH CÁC ĐOẠN SAU:\n\n" : "") + body);
  if (o.wantSummary) parts.push(`SAU KHI DỊCH XONG TẤT CẢ CÁC ĐOẠN TRÊN, viết thêm một mục cuối cùng bắt đầu bằng nhãn [[S]]: tóm tắt bằng tiếng Việt nội dung chương TỪ ĐẦU đến hết các đoạn vừa dịch (gộp tóm tắt cũ ở trên với nội dung mới), tối đa 150 từ, nêu ai đang nói/làm gì, giới tính và cách xưng hô giữa các nhân vật nếu rõ. Mục [[S]] không phải bản dịch.`);
  return parts.join("\n\n");
}

/**
 * Parses streamed output into { order -> text }. Works on partial text: the last paragraph may be incomplete.
 * Labels are 1-based in the prompt; we return 0-based orders. "T" is the chapter title.
 */
export function parseMarked(raw: string): { paras: Map<number, string>; title?: string; summary?: string; lastOrder: number | null } {
  const paras = new Map<number, string>();
  let title: string | undefined;
  let summary: string | undefined;
  let lastOrder: number | null = null;
  // Tolerates "[[ 3 ]]", "**[[3]]**" and similar variations some models produce.
  const re = /\*{0,2}\[\[\s*(\d+|T|S)\s*\]\]\*{0,2}/g;
  const marks: { label: string; start: number; end: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) marks.push({ label: m[1], start: m.index, end: m.index + m[0].length });
  marks.forEach((mk, i) => {
    const text = raw.slice(mk.end, i + 1 < marks.length ? marks[i + 1].start : raw.length).trim().replace(/^[:.\-–]\s*/, "");
    if (mk.label === "T") title = text;
    else if (mk.label === "S") { summary = text; lastOrder = null; }
    else { const o = Number(mk.label) - 1; paras.set(o, text); lastOrder = o; }
  });
  return { paras, title, summary, lastOrder };
}

export function buildSummaryPrompt(chapterNumber: number, translated: string, known: { characters: string[]; terms: string[] }) {
  return `Dưới đây là bản dịch tiếng Việt của chương ${chapterNumber}. Hãy trả về DUY NHẤT một JSON (không markdown) dạng:
{"summary": "tóm tắt 3-6 câu, nêu sự kiện chính, nhân vật xuất hiện, quan hệ và cách xưng hô mới",
 "characters": [{"originalName": "tên gốc", "translatedName": "tên dịch", "gender": "male|female|other|unknown", "pronouns": {"self": "", "others": ""}, "description": "1 câu"}],
 "glossary": [{"term": "từ gốc", "translation": "bản dịch", "type": "name|place|skill|item|other"}]}
Chỉ liệt kê nhân vật và thuật ngữ MỚI, quan trọng, chưa có trong danh sách đã biết.
Giới tính: chỉ ghi "male"/"female" khi bản gốc có bằng chứng rõ (he/she, 彼/彼女, 他/她, cách tự xưng, mô tả); không chắc thì ghi "unknown".
Nhân vật đã biết: ${known.characters.slice(0, 200).join(", ") || "(chưa có)"}
Thuật ngữ đã biết: ${known.terms.slice(0, 300).join(", ") || "(chưa có)"}

---
${translated.slice(0, 30_000)}`;
}
