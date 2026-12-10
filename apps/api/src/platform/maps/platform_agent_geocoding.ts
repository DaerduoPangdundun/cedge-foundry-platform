import {searchPlatformMapLocations} from './platform_map_geocoding.js';

/** Agent access to the configured platform geocoder, with no provider URL or
 * credential arguments and no implication that coordinates establish a route. */
export async function searchAgentMapLocations(input:unknown,search=searchPlatformMapLocations){
  const value=input&&typeof input==='object'&&!Array.isArray(input)?input as Record<string,unknown>:{};
  const query=typeof value.query==='string'?value.query.trim():'';
  if(!query||query.length>200)throw new Error('Provide a place name and city in query (1 to 200 characters).');
  const response=await search(query);
  return {ok:true,kind:'agent_place_search',query,provider:response.provider,retrievedAt:new Date().toISOString(),
    results:response.results.slice(0,6).map(location=>({id:location.id,name:location.name,address:location.address,
      longitude:location.longitude,latitude:location.latitude,featureType:location.featureType})),
    ambiguity:response.results.length>1?'multiple_candidates':'none',
    limitations:['Location candidates only. Verify city, address and venue before selecting.',
      'No route, travel time, accessibility, opening-hours or live availability evidence.']};
}
