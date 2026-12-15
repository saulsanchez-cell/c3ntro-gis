-- Que hace: SOLO SIGOprueba. Agrega a tu usuario de prueba a la lista de quien puede enviar el aviso a Conectividad; escribe y hace commit.
-- Proyecto: SIGOprueba (iadojhaibxpnirzijivf). NUNCA en produccion (alli ya queda el coordinador con el 01).
-- Antes de ejecutar: reemplaza PEGAR_UUID_USUARIO_PRUEBA por el UUID de tu usuario en SIGOprueba
--   (Authentication > Users). No lo guardes en el repo.
-- Resultado esperado: 1 fila con el nombre de tu perfil. Si falla con "invalid input syntax for type uuid", falta el reemplazo.
-- Por que hace falta: el 01 agrega el UUID fijo del coordinador, que en SIGOprueba no es tu usuario de prueba.
--   Despues, desde la app (ENVIAR A CONECTIVIDAD > CONFIGURAR) el coordinador agrega o quita a los demas.

begin;

do $$
begin
  if exists (select 1 from public.unidades_operativas
              where referencia_operativa not like 'SEED-%'
                and referencia_operativa not like 'PRUEBA-%') then
    raise exception 'Hay UOs reales en esta base: esto no parece SIGOprueba. Abortado.';
  end if;
end $$;

insert into public.enviadores_conectividad (profile_id, creado_por)
values ('PEGAR_UUID_USUARIO_PRUEBA', null)
on conflict (profile_id) do nothing;

select p.nombre from public.enviadores_conectividad e join public.profiles p on p.id = e.profile_id
 where e.profile_id = 'PEGAR_UUID_USUARIO_PRUEBA';

commit;
