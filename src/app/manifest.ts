import type {MetadataRoute} from 'next';
export default function manifest():MetadataRoute.Manifest{
  return {name:'Roam – Travel together',short_name:'Roam',description:'Plan a group trip with your crew.',id:'/dashboard',start_url:'/dashboard',scope:'/',display:'standalone',orientation:'any',background_color:'#f6f4ee',theme_color:'#285c4d',icons:[{src:'/icons/roam-192.png',sizes:'192x192',type:'image/png'},{src:'/icons/roam-512.png',sizes:'512x512',type:'image/png',purpose:'any'}]};
}
