import type { stagingDb } from '../exam-payment/_shared/staging-db.ts';

const referencedVisual =
  /\b(?:(?:following|shown|pictured|provided|below|above)\s+(?:diagram|figure|image|matrix|grid|illustration|chart|picture|drawing|pattern)|(?:diagram|figure|image|matrix|grid|illustration|chart|picture|drawing|pattern)\s+(?:(?:is\s+)?shown|pictured|below|above))\b|(?:الشكل|الرسم|الصورة|المصفوفة|الشبكة|المخطط|النمط)\s+(?:التالي[ة]?|الموضح[ة]?|المبيّن[ة]?|أدناه|أعلاه)/iu;

export function renderableGrid(grid: unknown): grid is (string | number | null)[][] {
  if (!Array.isArray(grid) || !grid.length || !Array.isArray(grid[0]) || grid[0].length<2) return false;
  const width=grid[0].length;
  return grid.every(row=>Array.isArray(row) && row.length===width &&
    row.every(cell=>cell===null || typeof cell==='string' || (typeof cell==='number' && Number.isFinite(cell))));
}

export function renderableQuestion(prompt: unknown,options: unknown,grid: unknown): boolean {
  if (typeof prompt!=='string' || !prompt.trim() || !Array.isArray(options) || options.length!==4 ||
    !options.every(option=>typeof option==='string'&&!!option.trim())) return false;
  if (grid!=null || referencedVisual.test(prompt)) return renderableGrid(grid);
  return true;
}

export async function checkOfficialPaper(
  db: ReturnType<typeof stagingDb>, codes: string[] | null | undefined, language: string | undefined,
): Promise<'ok'|'incomplete'|'unavailable'> {
  if (!codes || codes.length<40 || codes.length>80 || new Set(codes).size!==codes.length) return 'incomplete';
  const {data,error}=await db.from('question_bank')
    .select('legacy_id,prompt_en,prompt_ar,options_en,options_ar,visual_grid')
    .in('legacy_id',codes);
  if (error || !data) return 'unavailable';
  const items=new Map(data.map(item=>[item.legacy_id,item]));
  const ar=language==='ar';
  return codes.every(code=>{
    const item=items.get(code);
    return item && renderableQuestion(ar?item.prompt_ar:item.prompt_en,ar?item.options_ar:item.options_en,item.visual_grid);
  })?'ok':'incomplete';
}
