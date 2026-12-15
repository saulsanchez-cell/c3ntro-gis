-- Que hace: verifica permisos del aviso a Conectividad despues del 01 (solo lectura).
-- Proyecto: SIGOprueba (iadojhaibxpnirzijivf) y produccion (rtwjwfpaturmbmegwtys).
-- Resultado esperado: 6 filas, todas con ok = true. Despues correr la auditoria de seguridad
--   (../2026-11-02_seguridad-anon-y-profiles_sigoprueba/03_lectura_auditoria-seguridad.sql): 0 filas.

select 'RLS en las 3 tablas' as revision,
       (select bool_and(relrowsecurity) from pg_class
         where oid in ('public.destinatarios_correo'::regclass, 'public.enviadores_conectividad'::regclass,
                       'public.envios_conectividad'::regclass)) as ok
union all
select 'anon y public sin privilegios',
       not has_table_privilege('anon', 'public.destinatarios_correo', 'select, insert, update, delete, truncate, references, trigger')
       and not has_table_privilege('anon', 'public.enviadores_conectividad', 'select, insert, update, delete, truncate, references, trigger')
       and not has_table_privilege('anon', 'public.envios_conectividad', 'select, insert, update, delete, truncate, references, trigger')
       and not has_table_privilege('public', 'public.destinatarios_correo', 'select, insert, update, delete')
       and not has_table_privilege('public', 'public.enviadores_conectividad', 'select, insert, update, delete')
       and not has_table_privilege('public', 'public.envios_conectividad', 'select, insert, update, delete')
union all
select 'envios: authenticated solo SELECT, INSERT y UPDATE de estado y cancelado_por',
       has_table_privilege('authenticated', 'public.envios_conectividad', 'select, insert')
       and not has_table_privilege('authenticated', 'public.envios_conectividad', 'delete, truncate, references, trigger')
       and has_column_privilege('authenticated', 'public.envios_conectividad', 'estado', 'update')
       and not has_column_privilege('authenticated', 'public.envios_conectividad', 'destinatarios', 'update')
       and not has_column_privilege('authenticated', 'public.envios_conectividad', 'enviado_en', 'update')
union all
select 'politicas esperadas',
       (select array_agg(tablename || '.' || policyname order by tablename, policyname) from pg_policies
         where schemaname = 'public'
           and tablename in ('destinatarios_correo', 'enviadores_conectividad', 'envios_conectividad'))
       = array['destinatarios_correo.destinatarios_correo_delete', 'destinatarios_correo.destinatarios_correo_insert',
               'destinatarios_correo.destinatarios_correo_select', 'destinatarios_correo.destinatarios_correo_update',
               'enviadores_conectividad.enviadores_conectividad_delete', 'enviadores_conectividad.enviadores_conectividad_insert',
               'enviadores_conectividad.enviadores_conectividad_select',
               'envios_conectividad.envios_conectividad_cancelar', 'envios_conectividad.envios_conectividad_insert',
               'envios_conectividad.envios_conectividad_select']
union all
select 'funciones: no SECURITY DEFINER, search_path vacio, sin EXECUTE para anon ni public',
       (select bool_and(not prosecdef and coalesce(proconfig @> array['search_path=""'], false)
                        and not has_function_privilege('anon', oid, 'execute')
                        and not has_function_privilege('public', oid, 'execute'))
          from pg_proc where oid in ('public.puede_enviar_conectividad()'::regprocedure,
                                     'public.preparar_envio_conectividad()'::regprocedure))
union all
select 'lista de quien envia: ' || coalesce((select string_agg(p.nombre, ', ' order by p.nombre)
                                               from public.enviadores_conectividad e
                                               join public.profiles p on p.id = e.profile_id), '(vacia)'),
       true;
