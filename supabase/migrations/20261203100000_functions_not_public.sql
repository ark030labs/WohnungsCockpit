-- Neue Funktionen standardmäßig für niemanden ausführbar – diesmal wirklich.
--
-- 20261112200000_anon_read_only.sql entzieht `execute` nur „in schema public“. Postgres gibt jeder
-- neuen Funktion aber global das Ausführungsrecht für PUBLIC (alle Rollen, also auch anon), und ein
-- schema-bezogenes REVOKE nimmt nur schema-bezogene GRANTs zurück. Folge: Jede neue Funktion in
-- public wäre über /rest/v1/rpc/<name> mit dem öffentlichen Schlüssel aufrufbar, solange ihre
-- Migration sie nicht selbst sperrt. Die bestehenden Funktionen sind alle einzeln gesperrt, betroffen
-- wäre nur die nächste.
--
-- Ohne „in schema“ gilt das global für alle Funktionen, die diese Rolle (postgres) künftig anlegt.
-- Prüfen im SQL Editor (hinterlässt nichts):
--   begin;
--   create function public.zz_probe() returns int language sql as 'select 1';
--   select has_function_privilege('anon', 'public.zz_probe()', 'execute');  -- erwartet: false
--   rollback;
-- Trotzdem gilt weiter: Jede neue Funktion sperrt sich in ihrer Migration selbst
-- (tests/migrations.test.js prüft das).

alter default privileges revoke execute on functions from public;
