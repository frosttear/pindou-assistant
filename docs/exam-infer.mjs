import {env,InferenceSession,Tensor} from './native/ort.wasm.min.mjs'

// One worker per scan so that cancellation also releases the WASM heap.
env.wasm.wasmPaths=new URL('./native/',import.meta.url).href
env.wasm.numThreads=1
let session
self.onmessage=async({data:message})=>{
  try {
    if(message.model) {
      if(session) await session.release()
      if(message.wasm) env.wasm.wasmBinary=new Uint8Array(message.wasm)
      session=await InferenceSession.create(message.model,{executionProviders:['wasm']})
      postMessage({ready:true})
    } else {
      const {data,dims}=message
      const outputs=await session.run({[session.inputNames[0]]:new Tensor('float32',data,dims)})
      const result=outputs[session.outputNames[0]]
      postMessage({data:result.data,dims:result.dims},[result.data.buffer])
    }
  } catch(e) {postMessage({error:String(e)})}
}
