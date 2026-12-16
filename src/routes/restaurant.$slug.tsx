import { createFileRoute } from '@tanstack/react-router';
import { queryOptions, useSuspenseQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { CustomerExperience } from '@/components/platform/customer';
import { getPublicRestaurant } from '@/lib/platform.functions';
import { pageHead } from '@/lib/loyalty';
const restaurantQuery=(slug:string)=>queryOptions({queryKey:['public-restaurant',slug],queryFn:()=>getPublicRestaurant({data:{slug}}),staleTime:10000});
export const Route = createFileRoute('/restaurant/$slug')({
  validateSearch:z.object({qr:z.string().uuid().optional().catch(undefined),ref:z.string().max(20).optional().catch(undefined)}),
  loader:({context,params})=>context.queryClient.ensureQueryData(restaurantQuery(params.slug)),
  head: ({ loaderData,params }) => pageHead(loaderData?.restaurant.name??params.slug, `Explore the current menu, welcome rewards and ordering at ${loaderData?.restaurant.name??params.slug} with ONE SCAN.`),
  component: Restaurant,
}); 
function Restaurant() { const {slug}=Route.useParams();const {qr,ref}=Route.useSearch();const {data}=useSuspenseQuery(restaurantQuery(slug));return <CustomerExperience data={data} {...(qr?{qr}:{})} {...(ref?{referralCode:ref}:{})}/>; }
