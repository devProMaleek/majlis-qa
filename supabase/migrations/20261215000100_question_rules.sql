-- PRD FR-QST-005 to FR-QST-007: a question has 10 to 1,000 characters and no
-- leading or trailing whitespace. public.submit_question trims before storing.
alter table public.questions drop constraint questions_body_check;
alter table public.questions add constraint questions_body_rule check (
  char_length(body) between 10 and 1000
  and body !~ '^[[:space:]]'
  and body !~ '[[:space:]]$'
);
