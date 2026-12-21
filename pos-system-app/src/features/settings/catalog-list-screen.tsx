import { router } from 'expo-router';

import type { Catalog } from './catalog';
import { CatalogRoute } from './catalog-route';
import { SettingsList } from './settings-list';
import { useCatalogItems } from './use-catalog';

export function CatalogListScreen() {
  return <CatalogRoute>{(catalog) => <CatalogList key={catalog.slug} catalog={catalog} />}</CatalogRoute>;
}

function CatalogList({ catalog }: { catalog: Catalog }) {
  return (
    <SettingsList
      title={catalog.title}
      intro={catalog.intro}
      note={catalog.note}
      read={useCatalogItems(catalog)}
      matches={(item, wanted) => item.name.toLocaleLowerCase('es').includes(wanted)}
      subtitle={catalog.subtitle}
      onNew={() => router.push({ pathname: '/settings/[section]/new', params: { section: catalog.slug } })}
      onOpen={(item) =>
        router.push({ pathname: '/settings/[section]/[id]', params: { section: catalog.slug, id: item.id } })
      }
    />
  );
}
