-- Fixture question bank with one item per domain per exam. Install the DEV demo routines
-- verbatim after this fixture. Only the account and question data are synthetic.
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE auth.users (id uuid PRIMARY KEY,email text NOT NULL);
INSERT INTO auth.users VALUES ('64a9b59f-0dec-40d7-8f32-08e4f669d238','sample@example.test');
SELECT set_config('mindproof.fixture_user','64a9b59f-0dec-40d7-8f32-08e4f669d238',false);
CREATE TABLE public.demo_usage (
  email text,exam_tag text,used_count integer,last_at timestamptz,PRIMARY KEY(email,exam_tag)
);
CREATE TABLE public.demo_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,email text,exam_tag text,run_no integer,
  set_no integer,item_ids text[],answer_key smallint[],submitted_at timestamptz,answers smallint[],score integer
);
CREATE TABLE public.demo_questions(set_no integer,position integer,answer integer);
CREATE TABLE public.question_bank (
  legacy_id text PRIMARY KEY,exam_tag text,domain text,difficulty text,options_en jsonb,options_ar jsonb,
  prompt_en text,prompt_ar text,english_only boolean,visual_grid jsonb,idea_fingerprint text,correct_index integer
);
INSERT INTO public.question_bank
SELECT exam || ':' || domain,exam,domain,'medium','["One","Two","Three","Four"]','["واحد","اثنان","ثلاثة","أربعة"]',
  'Fixture question','سؤال تجريبي',false,NULL,exam || ':' || domain,0
FROM unnest(ARRAY['university-iq-preparation','university-cognitive-skills',
  'junior-reasoning-score','junior-cognitive-assessment','manager-reasoning-score','manager-cognitive-assessment',
  'senior-manager-reasoning-score','senior-manager-cognitive-assessment',
  'c-level-reasoning-score','c-level-cognitive-assessment']) exams(exam)
CROSS JOIN unnest(ARRAY['numerical','analytical','spatial','logical','linguistic']) domains(domain);
CREATE FUNCTION public.mindproof_question_pool(p_exam text,p_domain text,p_lang text)
RETURNS SETOF public.question_bank LANGUAGE sql STABLE
AS $$ SELECT * FROM public.question_bank WHERE exam_tag=p_exam AND (p_domain IS NULL OR domain=p_domain) $$;
