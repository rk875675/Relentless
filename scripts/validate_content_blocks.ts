// Used by 03_loader.py: validates every lesson's content_blocks with the SAME
// Zod schema the lessons Edge Function uses. Reads
// [{ sequence, content_blocks }] JSON on stdin; exits 1 if any lesson fails.
import { ContentBlocksSchema } from "../supabase/functions/_shared/content_blocks.ts";

const input = JSON.parse(await new Response(Deno.stdin.readable).text()) as Array<{
  sequence: number;
  content_blocks: unknown;
}>;

let failed = 0;
for (const lesson of input) {
  const result = ContentBlocksSchema.safeParse(lesson.content_blocks);
  if (result.success) {
    console.log(`schema: lesson ${lesson.sequence} OK`);
  } else {
    failed++;
    console.log(`schema: lesson ${lesson.sequence} FAIL`);
    for (const issue of result.error.issues) {
      console.log(`  - ${issue.path.join(".")}: ${issue.message}`);
    }
  }
}
Deno.exit(failed > 0 ? 1 : 0);
