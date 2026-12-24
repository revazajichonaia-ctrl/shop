-- Applied 2026-12-21. (The place_order rate limit from this step was superseded by 0003.)

alter table public.products
  add column brand text check (brand is null or char_length(brand) <= 80),
  add column size_label text check (size_label is null or char_length(size_label) <= 60),
  add column ingredients text check (ingredients is null or char_length(ingredients) <= 4000),
  add column usage text check (usage is null or char_length(usage) <= 2000);

insert into public.categories (name, slug, sort_order) values
  ('ცილა (პროტეინი)',          'protein',            1),
  ('ვიტამინები და მინერალები', 'vitamins-minerals',  2),
  ('ამინომჟავები',             'amino-acids',        3),
  ('კრეატინი',                 'creatine',           4),
  ('ომეგა 3',                  'omega-3',            5),
  ('ენერგია და ფოკუსი',        'energy-focus',       6),
  ('წონის კონტროლი',           'weight-control',     7)
on conflict (slug) do nothing;

insert into public.settings (key, value) values
  ('health_notice', to_jsonb('საკვები დანამატი არ არის წამალი და არ ცვლის დაბალანსებულ კვებას. ორსულობისას, ლაქტაციისას, ქრონიკული დაავადების ან წამლის მიღებისას გამოყენებამდე გაიარეთ კონსულტაცია ექიმთან. შეინახეთ ბავშვებისთვის მიუწვდომელ ადგილას.'::text))
on conflict (key) do nothing;
update public.settings set value = to_jsonb('დანამატების მაღაზია'::text)
  where key = 'store_name' and value = '"My Store"'::jsonb;
