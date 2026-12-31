"""Convert guoguo27/handwriting-segmenter (Apache-2.0) for PaperNovo.
Usage: python tools/pack-handwriting.py path/to/finetuned_e.onnx
Requires numpy and onnx. Only weight storage changes; activations are FP32.
"""
import hashlib
from pathlib import Path
import sys

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper

source = Path(sys.argv[1])
if hashlib.sha256(source.read_bytes()).hexdigest() != 'e396488615dff875476934b2d43c94ecc1d1545ad608e67be79bf8ef9d0b0087':
    raise ValueError('Expected guoguo27/handwriting-segmenter revision 5b35de7')
model = onnx.load(source)
graph = model.graph
weights = {node.input[1] for node in graph.node if node.op_type == 'Conv'}
prefix = []
for value in list(graph.initializer):
    if value.name not in weights:
        continue
    w = numpy_helper.to_array(value)
    name = value.name
    scale = np.maximum(np.max(abs(w), axis=(1,2,3), keepdims=True)/127, np.float32(1e-12))
    q = np.rint(w/scale).astype(np.int8)
    graph.initializer.remove(value)
    graph.initializer.extend([numpy_helper.from_array(q, name+'.int8'),numpy_helper.from_array(scale,name+'.scale')])
    prefix.extend([helper.make_node('Cast',[name+'.int8'],[name+'.fp'],to=TensorProto.FLOAT),
                   helper.make_node('Mul',[name+'.fp',name+'.scale'],[name])])
nodes = list(graph.node)
del graph.node[:]
graph.node.extend(prefix+nodes)
onnx.checker.check_model(model)
dest = Path(__file__).resolve().parents[1]/'docs/native/handwriting-v1.onnx'
data = model.SerializeToString()
for i, part in enumerate((data[:22000000], data[22000000:]), 1):
    dest.with_name(dest.name + '.part' + str(i)).write_bytes(part)
print(dest, len(data), hashlib.sha256(data).hexdigest())
