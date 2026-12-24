import { createFileRoute, notFound } from '@tanstack/react-router';
import { z } from 'zod';
import { Management } from '@/components/platform/management';
import { sections, type Section } from '@/lib/management';
import { pageHead } from '@/lib/loyalty';
function isSection(value: string): value is Section { return Object.prototype.hasOwnProperty.call(sections, value); }
export const Route = createFileRoute('/manage/$section')({
  validateSearch: z.object({ search: z.string().max(200).catch('').default('') }),
  beforeLoad: ({ params }) => { if (!isSection(params.section)) throw notFound(); },
  head: ({ params }) => pageHead(isSection(params.section) ? sections[params.section] : 'Workspace', `Manage ${params.section.replaceAll('-', ' ')} in your StampFlow restaurant workspace.`,{path:`/manage/${params.section}`,noindex:true}),
  component: ManagementPage,
});
function ManagementPage() {
  const { section } = Route.useParams();
  const { search } = Route.useSearch();
  if (!isSection(section)) return null;
  return <Management section={section} initialSearch={search}/>;
}
