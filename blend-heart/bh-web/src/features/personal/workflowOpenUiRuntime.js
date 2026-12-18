import {createLibrary,defineComponent,Renderer} from '@openuidev/vue-lang'
import {h} from 'vue'
import {z} from 'zod'

// A fixed local grammar only. Neither a model reply nor a workflow field can
// become OpenUI source. The provider passes a pre-bound Vue slot as safe data.
export const workflowCardSource='root = WorkflowStatus()'
export function workflowCardLibrary(renderCard){
 return createLibrary({root:'WorkflowStatus',components:[defineComponent({
  name:'WorkflowStatus',description:'本地只读工作流状态',props:z.object({}),
  component: {render:()=>renderCard()},
 })]})
}
export {Renderer}
