import {createConditionalReader} from '../shared/conditionalReader.js'
export function createRunListReader(load){
 return createConditionalReader(load,{
  valid:response=>Array.isArray(response?.runs),
  invalid:'未收到可读取的运行记录',
  changed:'无法核对运行记录版本，请重新刷新'
 })
}
