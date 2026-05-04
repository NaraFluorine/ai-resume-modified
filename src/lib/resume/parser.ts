type ResumeParseInput = {
  fileName: string;
  mimeType: string;
  fileBase64: string;
};

type ResumeParseResult = {
  markdown: string;
  provider: "zhipu" | "deepseek" | "bailian";
  model: string;
};

type ResumeProviderInput = {
  fileName: string;
  mimeType: string;
  fileType: string;
  fileBuffer: Buffer;
  sourceText?: string;
};

type ResumeProviderOutput = {
  markdown: string;
  model: string;
};

type ResumeProvider = (input: ResumeProviderInput) => Promise<ResumeProviderOutput>;

const EXT_TO_FILE_TYPE: Record<string, string> = {
  pdf: "PDF",
  docx: "DOCX",
  doc: "DOC",
  xls: "XLS",
  xlsx: "XLSX",
  ppt: "PPT",
  pptx: "PPTX",
  png: "PNG",
  jpg: "JPG",
  jpeg: "JPEG",
  csv: "CSV",
  txt: "TXT",
  md: "MD",
};

const MIME_TO_FILE_TYPE: Record<string, string> = {
  "application/pdf": "PDF",
  "application/msword": "DOC",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "DOCX",
  "application/vnd.ms-excel": "XLS",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "XLSX",
  "application/vnd.ms-powerpoint": "PPT",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "PPTX",
  "image/png": "PNG",
  "image/jpg": "JPG",
  "image/jpeg": "JPEG",
  "text/csv": "CSV",
  "text/plain": "TXT",
  "text/markdown": "MD",
};

const TEXT_FILE_TYPES = new Set(["TXT", "MD", "CSV"]);

function decodeBase64ToBuffer(base64: string) {
  return Buffer.from(base64, "base64");
}

function getFileType(fileName: string, mimeType: string) {
  const normalizedMime = mimeType.trim().toLowerCase();
  const byMime = MIME_TO_FILE_TYPE[normalizedMime];
  if (byMime) return byMime;

  const ext = fileName.split(".").pop()?.trim().toLowerCase() || "";
  const byExt = EXT_TO_FILE_TYPE[ext];
  if (byExt) return byExt;
  throw new Error(`暂不支持的文件类型：${fileName} (${mimeType || "unknown"})`);
}

function toProviderInput(input: ResumeParseInput): ResumeProviderInput {
  const fileBuffer = decodeBase64ToBuffer(input.fileBase64);
  if (fileBuffer.byteLength === 0) {
    throw new Error("文件内容为空，无法解析");
  }

  const fileType = getFileType(input.fileName, input.mimeType);
  if (!TEXT_FILE_TYPES.has(fileType)) {
    return {
      fileName: input.fileName,
      mimeType: input.mimeType,
      fileType,
      fileBuffer,
    };
  }

  const sourceText = fileBuffer.toString("utf-8").replace(/\u0000/g, "").trim();
  if (!sourceText) {
    throw new Error(
      `文件 ${input.fileName} (${input.mimeType || "unknown"}) 未提取到可解析文本`,
    );
  }
  return {
    fileName: input.fileName,
    mimeType: input.mimeType,
    fileType,
    fileBuffer,
    sourceText,
  };
}

async function parseByDeepseek(
  input: ResumeProviderInput,
): Promise<ResumeProviderOutput> {
  const { parseWithDeepseek } = await import("./providers/deepseek");
  return parseWithDeepseek(input);
}

async function parseByBailian(
  input: ResumeProviderInput,
): Promise<ResumeProviderOutput> {
  const { parseWithBailian } = await import("./providers/bailian");
  return parseWithBailian(input);
}

async function parseByZhipu(
  input: ResumeProviderInput,
): Promise<ResumeProviderOutput> {
  const { parseWithZhipu } = await import("./providers/zhipu");
  return parseWithZhipu(input);
}

function getProvider(): ResumeParseResult["provider"] {
  const raw = process.env.RESUME_PARSE_PROVIDER?.trim().toLowerCase();
  if (raw === "zhipu") return "zhipu";
  if (raw === "bailian") return "bailian";
  if (raw === "deepseek") return "deepseek";
  return "zhipu";
}

function getProviderExecutor(
  provider: ResumeParseResult["provider"],
): ResumeProvider {
  if (provider === "bailian") return parseByBailian;
  if (provider === "deepseek") return parseByDeepseek;
  return parseByZhipu;
}

export async function parseResumeToMarkdown(
  input: ResumeParseInput,
): Promise<ResumeParseResult> {
  const provider = getProvider();
  const providerInput = toProviderInput(input);
  const executor = getProviderExecutor(provider);
  const parsed = await executor(providerInput);
  return {
    markdown: parsed.markdown,
    provider,
    model: parsed.model,
  };
}

