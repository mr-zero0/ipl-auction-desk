// What the people pipeline ships: which Rocketbox avatars and which motion-capture clips.

/**
 * Adults who could sit at an auction table or stand on its stage. All eleven business avatars, plus
 * smart-casual adults picked by looking at the library's preview images (no children, uniforms,
 * beachwear or sportswear). `tex` is the texture file prefix inside the avatar's Textures folder.
 */
export const AVATARS = [
  { id: 'business-male-01', folder: 'Professions', name: 'Business_Male_01', tex: 'm005', gender: 'male', style: 'black suit, white shirt, red tie' },
  { id: 'business-male-02', folder: 'Professions', name: 'Business_Male_02', tex: 'm008', gender: 'male', style: 'navy suit, blue tie' },
  { id: 'business-male-03', folder: 'Professions', name: 'Business_Male_03', tex: 'm020', gender: 'male', style: 'charcoal suit, pale tie' },
  { id: 'business-male-04', folder: 'Professions', name: 'Business_Male_04', tex: 'm015', gender: 'male', style: 'grey waistcoat and shirt, bald' },
  { id: 'business-male-05', folder: 'Professions', name: 'Business_Male_05', tex: 'm016', gender: 'male', style: 'dark check suit, purple tie' },
  { id: 'business-male-06', folder: 'Professions', name: 'Business_Male_06', tex: 'm025', gender: 'male', style: 'white shirt, black trousers' },
  { id: 'business-male-07', folder: 'Professions', name: 'Business_Male_07', tex: 'm018', gender: 'male', style: 'white shirt and tie, jeans, bald' },
  { id: 'business-female-01', folder: 'Professions', name: 'Business_Female_01', tex: 'f014', gender: 'female', style: 'dark trouser suit, white blouse' },
  { id: 'business-female-02', folder: 'Professions', name: 'Business_Female_02', tex: 'f015', gender: 'female', style: 'burgundy jacket, dark trousers, spectacles', glasses: true },
  { id: 'business-female-03', folder: 'Professions', name: 'Business_Female_03', tex: 'f016', gender: 'female', style: 'taupe skirt suit' },
  { id: 'business-female-04', folder: 'Professions', name: 'Business_Female_04', tex: 'f020', gender: 'female', style: 'black trouser suit' },
  { id: 'male-adult-02', folder: 'Adults', name: 'Male_Adult_02', tex: 'm003', gender: 'male', style: 'beige jumper, dark trousers' },
  { id: 'male-adult-03', folder: 'Adults', name: 'Male_Adult_03', tex: 'm004', gender: 'male', style: 'grey tweed blazer, red shirt, silver hair' },
  { id: 'male-adult-07', folder: 'Adults', name: 'Male_Adult_07', tex: 'm013', gender: 'male', style: 'grey jacket, rust shirt, jeans' },
  { id: 'male-adult-08', folder: 'Adults', name: 'Male_Adult_08', tex: 'm014', gender: 'male', style: 'light-blue shirt, navy trousers' },
  { id: 'male-adult-14', folder: 'Adults', name: 'Male_Adult_14', tex: 'm012', gender: 'male', style: 'grey shirt, khaki chinos' },
  { id: 'male-adult-15', folder: 'Adults', name: 'Male_Adult_15', tex: 'm204', gender: 'male', style: 'white kurta pyjama, cap, beard' },
  { id: 'female-adult-05', folder: 'Adults', name: 'Female_Adult_05', tex: 'f005', gender: 'female', style: 'pink blazer, jeans' },
  { id: 'female-adult-09', folder: 'Adults', name: 'Female_Adult_09', tex: 'f009', gender: 'female', style: 'long grey cardigan, dark trousers' },
  { id: 'female-adult-15', folder: 'Adults', name: 'Female_Adult_15', tex: 'f018', gender: 'female', style: 'blue blouse, black skirt, boots' },
];

/** Source files of one avatar, relative to Assets/ in the repository. */
export function avatarSources(avatar) {
  const base = `Avatars/${avatar.folder}/${avatar.name}`;
  const files = [{ repo: `${base}/Export/${avatar.name}.fbx`, local: `${avatar.name}.fbx` }];
  const maps = ['body_color', 'body_normal', 'body_specular', 'head_color', 'head_normal', 'head_specular'];
  if (avatar.opacity !== false) maps.push('opacity_color');
  if (avatar.glasses) maps.push('glasses_opacity_color', 'glasses_normal');
  for (const map of maps) files.push({ repo: `${base}/Textures/${avatar.tex}_${map}.tga`, local: `${avatar.tex}_${map}.tga`, optional: map === 'opacity_color' });
  return files;
}
