import { checkOfficialPaper, renderableQuestion } from '../supabase/functions/_shared/official-paper.ts';

const choices = ['Circle','Square','Triangle','Diamond'];
const grid = [['▲','●'],['■','?']];

Deno.test('self-contained English and Arabic pattern prompts render without a separate image',()=>{
  for(const prompt of [
    'A sequence repeats in the order circle, square and triangle. Which symbol is next?',
    'تتكرر متتابعة من دائرة ومربع ومثلث. ما الشكل الذي يأتي بعد المثلث؟',
  ]){
    if(!renderableQuestion(prompt,choices,null))throw Error('Self-contained question was rejected');
  }
});

Deno.test('explicit references to a missing or malformed diagram cannot be drawn',()=>{
  for(const prompt of ['Use the following grid to choose the answer.','استخدم الشبكة التالية لاختيار الإجابة.']){
    if(renderableQuestion(prompt,choices,null)||renderableQuestion(prompt,choices,[['a','b'],['c']]))
      throw Error('Missing or irregular grid was accepted');
    if(!renderableQuestion(prompt,choices,grid))throw Error('Complete grid was rejected');
  }
  if(renderableQuestion('Choose an option',choices.slice(0,2),null))throw Error('Incomplete options were accepted');
});

Deno.test('checkout preflight rejects the entire paper if one item is unavailable or missing its image',async()=>{
  const ids=Array.from({length:40},(_,i)=>`fixture-${i}`);
  const valid=ids.map(id=>({legacy_id:id,prompt_en:'Choose the next shape: triangle, circle, triangle.',options_en:choices,visual_grid:null}));
  const testDb=(data:unknown,error:unknown=null)=>{
    return {from:()=>({select:()=>({in:()=>Promise.resolve({data,error})})})} as unknown as Parameters<typeof checkOfficialPaper>[0];
  };
  if(await checkOfficialPaper(testDb(valid),ids,'en')!=='ok')throw Error('Valid full paper was rejected');
  const invalid=[...valid];
  invalid[0]={...invalid[0],prompt_en:'Which shape is shown in the following diagram?'};
  if(await checkOfficialPaper(testDb(invalid),ids,'en')!=='incomplete')throw Error('Missing diagram was not caught');
  if(await checkOfficialPaper(testDb(valid.slice(1)),ids,'en')!=='incomplete')throw Error('Missing question was not caught');
  if(await checkOfficialPaper(testDb(null,Error('fixture')),ids,'en')!=='unavailable')throw Error('Read failure was not caught');
});
