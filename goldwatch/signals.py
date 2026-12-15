"""Run only the four frozen XAUUSD expressions against closed MT5 bars."""
import json
import math
import sys
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'AlphaMaster'))
import torch
from model_core.features import MT5FeatureEngineer as F
from model_core.vm import StackVM
from model_core.vocab import VOCAB_VERSION

torch.set_num_threads(2)
FEATURES = {
    'D1': {60:F._c_fractal_dim_30, 48:F._c_dmi_adx_14, 18:F._c_rel_ret20},
    'H4': {57:F._c_roll_skew_20, 58:F._c_roll_kurt_20, 13:F._c_ac1, 17:F._c_rel_ret5},
    'H1': {4:F._c_slope20},
    'M15': {31:F._c_trend_strength_50},
}


@lru_cache(maxsize=16)
@torch.inference_mode()
def factor(tf, candles):
    artifact = json.loads((ROOT/'exports/mt5'/f'{tf}_20Y_frozen_strategy.json').read_text(encoding='utf8'))
    if artifact['vocab_version'] != VOCAB_VERSION:
        raise ValueError('Formula vocabulary mismatch')
    vm = StackVM()
    source = torch.tensor(candles, dtype=torch.float32).T
    values = {name:source[i:i+1] for i,name in enumerate(('high','low','close'))}
    tensor = torch.zeros(1, vm.feat_offset, len(candles))
    for index, fn in FEATURES[tf].items():
        tensor[:,index,:] = fn(values)
    score = float(vm.execute(artifact['formula'],tensor)[0,-1])
    if not math.isfinite(score):
        raise ValueError('Nonfinite factor')
    return score


def consensus(signals):
    if len(signals)!=4:
        return None
    if all(s>0 for s in signals):
        return 1
    if all(s<0 for s in signals):
        return -1
    return 0


def calculate(bars):
    records = []
    votes = []
    for tf in FEATURES:
        closed = bars.get(tf, [])[:-1][-1500:]
        row = dict(tf=tf, count=len(closed))
        if len(closed)>=800:
            score = factor(tf,tuple(tuple(bar[2:5]) for bar in closed))
            strength = math.tanh(score)
            strength = strength if abs(strength)>=.05 else 0
            row.update(score=score, strength=strength, stamp=closed[-1][0])
            votes.append(strength)
        records.append(row)
    return dict(rows=records, consensus=consensus(votes))
