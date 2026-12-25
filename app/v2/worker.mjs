import {hash} from './domain.mjs';
import {solvePortfolio} from './portfolio.mjs';

self.onmessage = async ({data: {id, inputs, sensitivity}}) => {
  try {
    if (sensitivity) {
      const results = [];
      for (const entry of sensitivity) {
        results.push({costCase:entry.costCase, result:await solvePortfolio(entry.candidates, inputs.budget, inputs.options)});
      }
      self.postMessage({id, results});
      return;
    }
    const result = await solvePortfolio(inputs.candidates, inputs.budget, inputs.options);
    const receipt = {model:inputs.model, inputs, result, scenarioHash:await hash(inputs), resultHash:await hash(result)};
    self.postMessage({id, receipt});
  } catch (error) {
    self.postMessage({id, error:String(error.message || error)});
  }
};
