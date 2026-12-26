-- Habilita pgTAP para rodar supabase/tests no projeto remoto (testes fazem rollback).
create extension if not exists pgtap with schema extensions;
