import { authorizeMedia, upload, type Asset } from "./api";
export type SelectedFile = {
  path: string;
  name: string;
  size: number;
  asset?: Asset;
};
export const requestId = () =>
  Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);

export function appendTranscribedText(
  existing: string,
  transcript: string,
  maxLength = 19000,
): string {
  const cleaned = transcript.trim();
  if (!cleaned) return existing;
  const base = existing.replace(/\s+$/, "");
  const merged = base ? `${base}\n${cleaned}` : cleaned;
  return merged.slice(0, maxLength);
}

export type StructuredIntakeInput = {
  text?: string;
  address?: string;
  renovationType?: string;
  layoutType?: string;
  area?: string;
  budget?: string;
  timeline?: string;
  style?: string;
  household?: string[];
  priorities?: string[];
};

export function buildStructuredIntakeText(input: StructuredIntakeInput): string {
  const lines: string[] = [];
  const homeFacts = [
    input.address?.trim() ? `小区地址：${input.address.trim()}` : "",
    input.renovationType?.trim() ? `装修类型：${input.renovationType.trim()}` : "",
    input.layoutType?.trim() ? `户型格局：${input.layoutType.trim()}` : "",
    input.area?.trim() ? `建筑面积：${input.area.trim()}` : "",
    input.budget?.trim() ? `预期预算：${input.budget.trim()}` : "",
    input.timeline?.trim() ? `期望节奏：${input.timeline.trim()}` : "",
  ].filter(Boolean);

  const household = (input.household || []).map((v) => v.trim()).filter(Boolean);
  const priorities = (input.priorities || []).map((v) => v.trim()).filter(Boolean);
  const prefFacts = [
    input.style?.trim() ? `风格倾向：${input.style.trim()}` : "",
    household.length ? `常住成员：${household.join("、")}` : "",
    priorities.length ? `重点改造诉求：${priorities.join("、")}` : "",
  ].filter(Boolean);

  if (homeFacts.length) {
    lines.push(`【房屋档案】${homeFacts.join("；")}`);
  }
  if (prefFacts.length) {
    lines.push(`【居住与偏好】${prefFacts.join("；")}`);
  }
  const freeText = (input.text || "").trim();
  if (freeText) {
    lines.push(freeText);
  }
  return lines.join("\n").slice(0, 19000);
}

export function parseIntakeBriefItems(
  text: string | null | undefined,
): { label: string; value: string }[] {
  if (!text) return [];
  const items: { label: string; value: string }[] = [];
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line.startsWith("【")) continue;
    const stripped = line.replace(/^【[^】]+】/, "").trim();
    for (const seg of stripped.split("；")) {
      const idx = seg.indexOf("：");
      if (idx > 0) {
        const label = seg.slice(0, idx).trim();
        const value = seg.slice(idx + 1).trim();
        if (label && value) {
          items.push({ label, value });
        }
      }
    }
  }
  return items;
}

export async function selectFiles(
  kind: string,
  remaining: number,
): Promise<SelectedFile[]> {
  if (remaining < 1) throw new Error("最多选择 6 个附件");
  await authorizeMedia();
  const files =
    kind === "image"
      ? await new Promise<SelectedFile[]>((resolve, reject) =>
          wx.chooseMedia({
            count: remaining,
            mediaType: ["image"],
            sourceType: ["album", "camera"],
            success: (r) =>
              resolve(
                r.tempFiles.map((f) => ({
                  path: f.tempFilePath,
                  name: "photo." + (f.tempFilePath.split(".").pop() || "jpg"),
                  size: f.size,
                })),
              ),
            fail: reject,
          }),
        )
      : await new Promise<SelectedFile[]>((resolve, reject) =>
          wx.chooseMessageFile({
            count: remaining,
            type: "all",
            success: (r) =>
              resolve(
                r.tempFiles.map((f) => ({
                  path: f.path,
                  name: f.name,
                  size: f.size,
                })),
              ),
            fail: reject,
          }),
        );
  if (files.some((f) => f.size > 20 * 1024 * 1024))
    throw new Error("单个附件最多 20MB，请重新选择");
  return files;
}
export async function uploadFiles(
  files: SelectedFile[],
  changed: (files: SelectedFile[]) => void,
) {
  for (const file of files) {
    if (!file.asset) {
      file.asset = await upload(file.path, file.name);
      changed([...files]);
    }
  }
  return files.map((f) => f.asset!.id);
}
