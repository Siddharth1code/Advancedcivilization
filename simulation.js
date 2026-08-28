
const sim = {
  params: {
    population: 10000, simulationYears: 100, automation: 0.90,
    energyAbundance: 0.95, materialAbundance: 0.90, residualScarcity: 0.20,
    money: true, markets: true, privateOwnership: true, redistribution: false,
    redistributionRate: 0.0, baseFoodProduction: 2.0, baseEnergyProduction: 2.0,
    baseManufacturingProduction: 1.0, landPerPerson: 0.30,
    uniqueGoodsPerPerson: 0.05, averageInitialWealth: 1000.0,
    tradingProbability: 0.70, priceSensitivity: 1.50, randomSeed: 42
  },
  results: { hasResults:false }
};

function mulberry32(seed) {
  return function() {
    let t = seed += 0x6D2B79F5;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// Seeded normal/lognormal generators corresponding to the C++ model's
// random preference and initial-wealth distributions.
function normal(rng) {
  let u=0,v=0;
  while(u===0) u=rng();
  while(v===0) v=rng();
  return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);
}
function lognormal(rng, mu, sigma) {
  return Math.exp(mu + sigma*normal(rng));
}
function gini(values) {
  if (!values.length) return 0;
  values = values.map(v=>Math.max(0,v)).sort((a,b)=>a-b);
  const sum = values.reduce((a,b)=>a+b,0);
  if (sum === 0) return 0;
  let weighted=0;
  for(let i=0;i<values.length;i++) weighted += (i+1)*values[i];
  const n=values.length;
  return (2*weighted)/(n*sum) - (n+1)/n;
}

function runSimulation() {
  const p = sim.params;
  const rng = mulberry32(p.randomSeed);

  // The original C++ creates one Agent object per person. For browser
  // performance, this implementation stores the same fields in typed arrays.
  const n = Math.max(1, Math.floor(p.population));
  const money = new Float64Array(n);
  const food = new Float64Array(n);
  const energy = new Float64Array(n);
  const manufactured = new Float64Array(n);
  const housing = new Float64Array(n);
  const land = new Float64Array(n);
  const uniqueGoods = new Float64Array(n);
  const foodPref = new Float64Array(n);
  const energyPref = new Float64Array(n);
  const manufacturingPref = new Float64Array(n);
  const housingPref = new Float64Array(n);
  const landPref = new Float64Array(n);
  const uniquePref = new Float64Array(n);

  for(let i=0;i<n;i++){
    money[i] = p.money ? lognormal(rng, Math.log(p.averageInitialWealth), 0.5) : 0;
    foodPref[i] = 0.3 + rng()*1.7;
    energyPref[i] = 0.3 + rng()*1.7;
    manufacturingPref[i] = 0.3 + rng()*1.7;
    housingPref[i] = 0.3 + rng()*1.7;
    landPref[i] = 0.3 + rng()*1.7;
    uniquePref[i] = 0.3 + rng()*1.7;
  }

  let foodSupply=0, energySupply=0, manufacturedSupply=0, housingSupply=0;
  let landSupply=0, uniqueSupply=0;
  let foodPrice=0, energyPrice=0, manufacturingPrice=0, landPrice=0, uniquePrice=0;
  let totalTrade=0;

  for(let year=0; year<p.simulationYears; year++){
    const automationFactor = 1 + 9*p.automation;
    const energyFactor = 1 + 9*p.energyAbundance;
    const materialFactor = 1 + 9*p.materialAbundance;
    const scarcityMultiplier = 1 - 0.75*p.residualScarcity;

    const foodProduction = p.baseFoodProduction*automationFactor*energyFactor*n*scarcityMultiplier;
    const energyProduction = p.baseEnergyProduction*automationFactor*n;
    const manufacturingProduction = p.baseManufacturingProduction*automationFactor*energyFactor*materialFactor*n*scarcityMultiplier;
    const housingProduction = n*(0.5+p.automation*5)*(0.5+p.materialAbundance*5);

    foodSupply += foodProduction;
    energySupply += energyProduction;
    manufacturedSupply += manufacturingProduction;
    housingSupply += housingProduction;
    landSupply = n*p.landPerPerson*(1-0.70*p.residualScarcity);
    uniqueSupply = n*p.uniqueGoodsPerPerson;

    const foodPer = foodProduction/n;
    const energyPer = energyProduction/n;
    const manufPer = manufacturingProduction/n;
    const housingPer = housingProduction/n*0.05;

    for(let i=0;i<n;i++){
      food[i] += foodPer;
      energy[i] += energyPer;
      manufactured[i] += manufPer;
      housing[i] += housingPer;
    }

    let foodDemand=0, energyDemand=0, manufacturedDemand=0, housingDemand=0, landDemand=0, uniqueDemand=0;
    for(let i=0;i<n;i++){
      foodDemand += 1.0;
      energyDemand += 1.0;
      manufacturedDemand += 0.05*manufacturingPref[i];
      housingDemand += 0.10*housingPref[i];
      landDemand += 0.10*landPref[i];
      uniqueDemand += 0.03*uniquePref[i];
    }

    function price(supply,demand,abundant){
      if(supply<=0) return 1e9;
      const ratio=demand/supply;
      if(abundant && supply>demand*5)
        return 0.01/(1+supply/Math.max(1,demand));
      return 10*Math.pow(Math.max(0.001,ratio),p.priceSensitivity);
    }
    foodPrice=price(foodSupply,foodDemand,true);
    energyPrice=price(energySupply,energyDemand,true);
    manufacturingPrice=price(manufacturedSupply,manufacturedDemand,true);
    landPrice=price(landSupply,landDemand,false);
    uniquePrice=price(uniqueSupply,uniqueDemand,false);

    if(p.markets && p.money){
      for(let i=0;i<n;i++){
        if(rng()>p.tradingProbability) continue;
        if(landPref[i]>1 && money[i]>=landPrice && land[i]<1){
          money[i]-=landPrice; land[i]+=1; totalTrade+=landPrice;
        }
        if(uniquePref[i]>1 && money[i]>=uniquePrice && uniqueGoods[i]<1){
          money[i]-=uniquePrice; uniqueGoods[i]+=1; totalTrade+=uniquePrice;
        }
      }
    }

    if(p.redistribution && p.money && p.redistributionRate>0){
      let total=0;
      for(let i=0;i<n;i++) total+=money[i];
      const avg=total/n;
      for(let i=0;i<n;i++) money[i] += (avg-money[i])*p.redistributionRate;
    }

    for(let i=0;i<n;i++){
      food[i]=Math.max(0,food[i]-1);
      energy[i]=Math.max(0,energy[i]-1);
      manufactured[i]=Math.max(0,manufactured[i]-0.02);
    }
  }

  let totalUtility=0,totalWealth=0;
  const wealth=new Array(n), landValues=new Array(n);
  for(let i=0;i<n;i++){
    totalUtility += foodPref[i]*Math.sqrt(Math.max(0,food[i]))
      + energyPref[i]*Math.sqrt(Math.max(0,energy[i]))
      + manufacturingPref[i]*Math.sqrt(Math.max(0,manufactured[i]))
      + housingPref[i]*Math.sqrt(Math.max(0,housing[i]))
      + landPref[i]*Math.sqrt(Math.max(0,land[i]))
      + uniquePref[i]*Math.sqrt(Math.max(0,uniqueGoods[i]));
    totalWealth += money[i];
    wealth[i]=money[i]; landValues[i]=land[i];
  }

  const avgUtility=totalUtility/n, avgWealth=totalWealth/n;
  const wealthGini=gini(wealth), landGini=gini(landValues);
  const abundance=(p.automation+p.energyAbundance+p.materialAbundance)/3;
  let type;
  if(abundance>0.85 && p.residualScarcity<0.20) type="Extreme Post-Scarcity";
  else if(abundance>0.70 && p.residualScarcity<0.40) type="Advanced Post-Scarcity";
  else if(abundance>0.50 && p.residualScarcity<0.60) type="Materially Abundant Civilization";
  else type="Residual-Scarcity Civilization";

  const scarcity = p.residualScarcity<0.20 ? "Very little material scarcity remains."
    : p.residualScarcity<0.40 ? "Most basic material needs are abundant, but some scarcity remains."
    : "Scarcity remains an important constraint.";
  const marketsText = p.markets && p.money ? "Markets and money remain active for scarce or positional goods."
    : p.markets ? "Markets remain, but money is not the main allocation mechanism."
    : "Markets are disabled, so allocation is primarily non-market.";
  const inequality = wealthGini<0.20 ? "Wealth inequality is relatively low."
    : wealthGini<0.40 ? "Wealth inequality is moderate."
    : "Wealth inequality is high.";

  const report = `This civilization became ${type}. ${scarcity} ${marketsText} ${inequality} Automation, energy abundance and material abundance strongly increase productive capacity. The remaining economic competition is concentrated around scarce resources such as land and unique goods. Total recorded market trade in the simulation was ${totalTrade.toFixed(1)}.`;

  sim.results={hasResults:true, type, avgUtility, avgWealth, wealthGini, landGini,
    foodPrice, energyPrice, manufacturingPrice, landPrice, uniquePrice, abundance, report};
  renderResults();
}

function renderResults(){
  const r=sim.results;
  document.getElementById("status").textContent=r.hasResults?"SIMULATION COMPLETE":"READY";
  if(!r.hasResults) return;
  document.getElementById("type").textContent=r.type;
  document.getElementById("outcomeSub").textContent="The classification is generated from abundance and residual scarcity.";
  const vals={
    utility:r.avgUtility.toFixed(2), wealth:r.avgWealth.toFixed(2),
    wg:r.wealthGini.toFixed(3), lg:r.landGini.toFixed(3),
    food:r.foodPrice.toFixed(4), energy:r.energyPrice.toFixed(4),
    manuf:r.manufacturingPrice.toFixed(4), land:r.landPrice.toFixed(3),
    unique:r.uniquePrice.toFixed(3)
  };
  for(const [id,val] of Object.entries(vals)) document.getElementById(id).textContent=val;
  document.getElementById("report").value=r.report;
}

function bind(){
  const ids=["automation","energyAbundance","materialAbundance","residualScarcity","tradingProbability"];
  ids.forEach(id=>{
    const el=document.getElementById(id), out=document.getElementById(id+"Value");
    el.addEventListener("input",()=>{sim.params[id]=Number(el.value); out.textContent=Math.round(Number(el.value)*100)+"%";});
  });
  ["money","markets","privateOwnership","redistribution"].forEach(id=>{
    document.getElementById(id).addEventListener("change",e=>sim.params[id]=e.target.checked);
  });
  document.getElementById("population").addEventListener("change",e=>sim.params.population=Math.max(100,Math.min(1000000,Number(e.target.value)||10000)));
  document.getElementById("simulationYears").addEventListener("change",e=>sim.params.simulationYears=Math.max(1,Math.min(1000,Number(e.target.value)||100)));
  document.getElementById("run").addEventListener("click",runSimulation);
}
document.addEventListener("DOMContentLoaded",bind);
