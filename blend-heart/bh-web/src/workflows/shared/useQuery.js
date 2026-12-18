import {computed} from "vue"
import {useRouter,useRoute} from "vue-router"

export function useQuery(key,fallback="",options=[],reset=[]){
 const router=useRouter(), route=useRoute()
 return computed({
   get(){
    const value=route.query[key]
    return typeof value==="string"&&(!options.length||options.includes(value))?value:fallback
   },
   set(value){
    const query={...route.query,[key]:value&&value!==fallback?value:undefined}
    for(const name of reset)delete query[name]
    router.replace({path:route.path,query})
   }
 })
}
