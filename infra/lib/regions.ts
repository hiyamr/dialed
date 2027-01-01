// AWS hosts its scikit-learn image under a different account in each region.
// Regions without Nova Lite of their own borrow it from a neighbour through a us., ca., eu. or apac. id.
const NOVA_LITE = 'amazon.nova-lite-v1:0'

export const REGIONS: Record<string, { sklearnAccount: string; model: string }> = {
  'ap-northeast-1': { sklearnAccount: '354813040037', model: NOVA_LITE },
  'ap-northeast-2': { sklearnAccount: '366743142698', model: `apac.${NOVA_LITE}` },
  'ap-south-1': { sklearnAccount: '720646828776', model: `apac.${NOVA_LITE}` },
  'ap-southeast-1': { sklearnAccount: '121021644041', model: `apac.${NOVA_LITE}` },
  'ap-southeast-2': { sklearnAccount: '783357654285', model: NOVA_LITE },
  'ca-central-1': { sklearnAccount: '341280168497', model: `ca.${NOVA_LITE}` },
  'eu-central-1': { sklearnAccount: '492215442770', model: `eu.${NOVA_LITE}` },
  'eu-north-1': { sklearnAccount: '662702820516', model: NOVA_LITE },
  'eu-west-1': { sklearnAccount: '141502667606', model: `eu.${NOVA_LITE}` },
  'eu-west-2': { sklearnAccount: '764974769150', model: NOVA_LITE },
  'eu-west-3': { sklearnAccount: '659782779980', model: `eu.${NOVA_LITE}` },
  'us-east-1': { sklearnAccount: '683313688378', model: NOVA_LITE },
  'us-east-2': { sklearnAccount: '257758044811', model: NOVA_LITE },
  'us-west-1': { sklearnAccount: '746614075791', model: `us.${NOVA_LITE}` },
  'us-west-2': { sklearnAccount: '246618743249', model: NOVA_LITE },
}
