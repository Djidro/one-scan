import { createFileRoute, Link, type ErrorComponentProps } from '@tanstack/react-router';
import { queryOptions, useSuspenseQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { CustomerExperience } from '@/components/platform/customer';
import { getPublicRestaurant } from '@/lib/platform.functions';
import { pageHead } from '@/lib/loyalty';
const restaurantQuery=(slug:string)=>queryOptions({queryKey:['public-restaurant',slug],queryFn:()=>getPublicRestaurant({data:{slug}}),staleTime:10000});
export const Route = createFileRoute('/restaurant/$slug')({
  validateSearch:z.object({qr:z.string().uuid().optional().catch(undefined),table:z.string().trim().min(1).max(40).optional().catch(undefined),ref:z.string().max(20).optional().catch(undefined)}),
  loader:({context,params})=>context.queryClient.ensureQueryData(restaurantQuery(params.slug)),
  head: ({ loaderData,params }) => pageHead(loaderData?.restaurant?.name??params.slug, `Explore the current menu, welcome rewards and ordering at ${loaderData?.restaurant?.name??params.slug} with StampFlow.`),
  component: Restaurant,
  errorComponent: RestaurantError,
});
function RestaurantError({error,reset}:ErrorComponentProps){
 const notFound=error instanceof Error&&error.message==='Restaurant not found';
 return <div className="flex min-h-screen items-center justify-center bg-background px-4"><div className="max-w-md text-center">
 <h1 className="text-2xl font-semibold text-foreground">{notFound?'Restaurant not found':'Menu could not be loaded'}</h1>
 <p className="mt-2 text-sm text-muted-foreground">{notFound?'This restaurant link does not exist or is no longer available. Check the QR code or link and try again.':'Something went wrong while loading this menu. Please try again.'}</p>
 <div className="mt-6 flex flex-wrap justify-center gap-2">{!notFound&&<button onClick={reset} className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">Try again</button>}<Link to="/" className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground">Go home</Link></div>
 </div></div>;
}
function Restaurant() { const {slug}=Route.useParams();const {qr,table,ref}=Route.useSearch();const {data}=useSuspenseQuery(restaurantQuery(slug));if(!data.restaurant)return <div className="flex min-h-screen items-center justify-center bg-background px-4"><div className="max-w-md text-center"><h1 className="text-2xl font-semibold text-foreground">Restaurant not found</h1><p className="mt-2 text-sm text-muted-foreground">This restaurant link does not exist or is no longer available. Check the QR code or link and try again.</p><div className="mt-6"><Link to="/" className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground">Go home</Link></div></div></div>;return <CustomerExperience data={{restaurant:data.restaurant,products:data.products}} {...(qr?{qr}:{})} {...(table?{initialTable:table}:{})} {...(ref?{referralCode:ref}:{})}/>; }
