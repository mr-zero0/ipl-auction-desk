import { makeRng, shuffle, type Rng } from '@/lib/rng';
import type { BowlingType, Player, Role } from '@/lib/types';

const COUNTRY: Record<string, string> = {
  IND: 'India', AUS: 'Australia', ENG: 'England', SA: 'South Africa', NZ: 'New Zealand',
  WI: 'West Indies', AFG: 'Afghanistan', SL: 'Sri Lanka', BAN: 'Bangladesh', IRE: 'Ireland',
};

/**
 * Name|Country|Role|BowlType|Base(L)|Matches|Runs|SR|Wkts|Econ|bat|bowl
 * Career figures are rounded approximations for flavour, not an official record.
 */
const RAW = `
Virat Kohli|IND|BAT||200|252|8004|132|4|8.8|95|15
Rohit Sharma|IND|BAT||200|257|6628|131|15|8.0|88|18
Shubman Gill|IND|BAT||200|103|3216|136|0|0|90|10
Suryakumar Yadav|IND|BAT||200|150|3594|146|0|0|93|12
Yashasvi Jaiswal|IND|BAT||200|53|1607|151|0|0|90|14
Ruturaj Gaikwad|IND|BAT||200|66|2380|137|0|0|87|10
Shreyas Iyer|IND|BAT||200|115|3127|127|0|0|87|12
Tilak Varma|IND|BAT||150|38|1156|146|0|0|85|20
Rinku Singh|IND|BAT||150|46|893|143|0|0|82|10
Sai Sudharsan|IND|BAT||150|25|1034|140|0|0|86|10
Abhishek Sharma|IND|BAT||200|63|1377|156|11|8.8|88|30
Rajat Patidar|IND|BAT||150|27|799|159|0|0|82|10
Ajinkya Rahane|IND|BAT||100|185|4642|123|1|7.0|74|10
Devdutt Padikkal|IND|BAT||100|64|1559|123|0|0|74|10
Prithvi Shaw|IND|BAT||75|79|1892|148|0|0|72|10
Mayank Agarwal|IND|BAT||100|127|2661|133|0|0|72|10
Manish Pandey|IND|BAT||75|171|3850|121|0|0|68|10
Rahul Tripathi|IND|BAT||75|95|2236|139|0|0|72|12
Nitish Rana|IND|BAT||100|107|2636|135|10|8.6|75|28
Shashank Singh|IND|BAT||75|24|423|162|1|9.0|78|18
Karun Nair|IND|BAT||50|76|1496|128|0|0|72|10
Ayush Badoni|IND|BAT||50|42|634|134|2|8.5|73|22
Nehal Wadhera|IND|BAT||50|20|350|140|0|0|74|14
Angkrish Raghuvanshi|IND|BAT||50|10|163|155|0|0|73|10
Priyansh Arya|IND|BAT||50|17|475|179|0|0|78|10
Vaibhav Suryavanshi|IND|BAT||50|7|252|206|0|0|77|10
Sameer Rizvi|IND|BAT||50|13|172|140|0|0|68|12
Abdul Samad|IND|BAT||50|50|577|146|2|10|71|16
Ashutosh Sharma|IND|BAT||50|11|189|167|0|0|73|12
Shahrukh Khan|IND|BAT||50|40|553|152|1|9|72|16
Travis Head|AUS|BAT||200|25|772|173|2|10|91|24
David Warner|AUS|BAT||200|184|6565|140|0|0|80|10
Faf du Plessis|SA|BAT||200|145|4571|136|0|0|80|10
David Miller|SA|BAT||150|130|2924|139|0|0|82|10
Shimron Hetmyer|WI|BAT||150|72|1243|152|0|0|80|10
Tim David|AUS|BAT||200|38|659|170|0|0|83|18
Harry Brook|ENG|BAT||200|11|190|124|0|0|80|12
Kane Williamson|NZ|BAT||200|79|2128|125|0|0|76|14
Aiden Markram|SA|BAT||200|44|995|131|4|8.5|80|30
Jake Fraser-McGurk|AUS|BAT||150|9|330|234|0|0|77|10
Rovman Powell|WI|BAT||150|27|360|147|0|0|74|16
Devon Conway|NZ|BAT||200|23|924|141|0|0|81|10
Rilee Rossouw|SA|BAT||150|22|473|163|0|0|75|10
Dewald Brevis|SA|BAT||75|10|230|133|1|9|79|18
Tristan Stubbs|SA|BAT||150|18|405|171|1|10|81|16
Steve Smith|AUS|BAT||200|103|2485|128|0|0|74|12
Finn Allen|NZ|BAT||150|0|0|165|0|0|77|10
Pathum Nissanka|SL|BAT||100|0|0|128|0|0|76|10
Rishabh Pant|IND|WK||200|111|3284|148|0|0|89|5
KL Rahul|IND|WK||200|132|4683|134|0|0|89|5
Sanju Samson|IND|WK||200|168|4419|138|0|0|87|5
Ishan Kishan|IND|WK||200|105|2644|135|0|0|82|5
MS Dhoni|IND|WK||200|264|5243|137|0|0|76|5
Dhruv Jurel|IND|WK||100|27|347|152|0|0|78|5
Jitesh Sharma|IND|WK||100|40|730|151|0|0|78|5
KS Bharat|IND|WK||75|10|199|122|0|0|64|5
Prabhsimran Singh|IND|WK||100|34|756|146|0|0|78|5
Abishek Porel|IND|WK||75|18|360|148|0|0|74|5
Anuj Rawat|IND|WK||50|24|318|119|0|0|64|5
Jos Buttler|ENG|WK||200|107|3582|147|0|0|92|5
Heinrich Klaasen|SA|WK||200|35|993|168|0|0|92|5
Quinton de Kock|SA|WK||200|107|3157|134|0|0|84|5
Nicholas Pooran|WI|WK||200|76|1769|162|0|0|90|5
Phil Salt|ENG|WK||200|21|653|175|0|0|88|5
Jonny Bairstow|ENG|WK||200|50|1589|144|0|0|80|5
Rahmanullah Gurbaz|AFG|WK||200|14|289|133|0|0|78|5
Josh Inglis|AUS|WK||200|0|0|150|0|0|82|5
Ryan Rickelton|SA|WK||100|0|0|145|0|0|80|5
Shai Hope|WI|WK||125|9|183|150|0|0|76|5
Tim Seifert|NZ|WK||125|3|26|110|0|0|73|5
Hardik Pandya|IND|AR|PACE|200|137|2525|146|64|9.0|86|76
Ravindra Jadeja|IND|AR|SPIN|200|240|2959|129|160|7.6|80|82
Axar Patel|IND|AR|SPIN|200|150|1653|130|123|7.3|78|83
Washington Sundar|IND|AR|SPIN|200|60|378|116|37|7.5|68|76
Shivam Dube|IND|AR|PACE|200|65|1502|146|5|9.9|82|35
Krunal Pandya|IND|AR|SPIN|200|127|1647|132|76|7.4|72|77
Nitish Kumar Reddy|IND|AR|PACE|150|15|303|143|3|11.6|78|58
Venkatesh Iyer|IND|AR|PACE|200|50|1326|137|3|9.5|79|35
Riyan Parag|IND|AR|SPIN|150|70|1173|136|4|9.6|81|42
Shardul Thakur|IND|AR|PACE|200|95|307|138|94|9.2|52|74
Deepak Hooda|IND|AR|SPIN|75|118|1465|130|10|8.5|66|40
Vijay Shankar|IND|AR|PACE|75|72|1115|129|9|9.0|66|44
Rahul Tewatia|IND|AR|SPIN|100|93|1013|133|32|8.0|72|52
Shahbaz Ahmed|IND|AR|SPIN|75|55|540|125|22|8.6|64|62
Ramandeep Singh|IND|AR|PACE|75|19|170|170|6|11|72|40
Andre Russell|WI|AR|PACE|200|127|2484|175|115|9.3|86|76
Sunil Narine|WI|AR|SPIN|200|177|1534|166|180|6.7|80|90
Glenn Maxwell|AUS|AR|SPIN|200|134|2771|156|37|8.3|83|58
Marcus Stoinis|AUS|AR|PACE|200|96|1866|142|43|9.6|82|58
Cameron Green|AUS|AR|PACE|200|29|707|153|16|9.1|80|68
Mitchell Marsh|AUS|AR|PACE|200|42|665|127|37|8.5|82|64
Sam Curran|ENG|AR|PACE|200|59|883|135|58|9.8|74|74
Liam Livingstone|ENG|AR|SPIN|200|39|939|162|11|9.0|80|50
Rachin Ravindra|NZ|AR|SPIN|150|10|222|160|0|9.5|78|48
Marco Jansen|SA|AR|PACE|125|21|66|109|20|9.5|60|80
Will Jacks|ENG|AR|SPIN|200|8|230|175|2|9.6|80|45
Moeen Ali|ENG|AR|SPIN|200|67|1162|141|35|7.1|72|68
Mitchell Santner|NZ|AR|SPIN|200|18|56|100|15|6.9|55|78
Azmatullah Omarzai|AFG|AR|PACE|150|7|42|110|4|10|70|70
Mohammad Nabi|AFG|AR|SPIN|150|24|215|143|15|7.6|66|70
Romario Shepherd|WI|AR|PACE|150|10|115|190|3|11|72|62
Jason Holder|WI|AR|PACE|200|46|259|124|53|8.6|58|74
Daryl Mitchell|NZ|AR|PACE|200|15|351|131|3|9.6|80|40
Ben Stokes|ENG|AR|PACE|200|45|935|133|28|8.7|80|66
Wanindu Hasaranga|SL|AR|SPIN|200|26|72|88|35|8.1|58|84
Shakib Al Hasan|BAN|AR|SPIN|100|71|793|124|63|7.4|62|74
Glenn Phillips|NZ|AR|SPIN|200|8|65|105|2|9|78|40
Kyle Mayers|WI|AR|PACE|150|13|379|144|0|10|76|40
Jasprit Bumrah|IND|BOWL|PACE|200|133|68|88|165|7.3|12|97
Mohammed Shami|IND|BOWL|PACE|200|110|74|90|127|8.4|10|84
Mohammed Siraj|IND|BOWL|PACE|200|93|107|90|93|8.6|10|84
Arshdeep Singh|IND|BOWL|PACE|200|65|29|80|76|9.0|10|87
Bhuvneshwar Kumar|IND|BOWL|PACE|200|176|297|95|181|7.6|20|82
Deepak Chahar|IND|BOWL|PACE|200|81|80|130|77|8.0|22|78
Harshal Patel|IND|BOWL|PACE|200|105|236|128|135|8.7|24|80
T Natarajan|IND|BOWL|PACE|200|61|8|60|67|8.8|8|80
Avesh Khan|IND|BOWL|PACE|200|63|37|95|74|9.0|10|78
Prasidh Krishna|IND|BOWL|PACE|200|51|5|60|49|8.9|8|82
Mayank Yadav|IND|BOWL|PACE|200|4|0|0|7|7.0|6|78
Harshit Rana|IND|BOWL|PACE|150|21|2|50|25|9.1|18|80
Khaleel Ahmed|IND|BOWL|PACE|200|57|8|60|74|8.8|8|79
Mukesh Kumar|IND|BOWL|PACE|200|20|1|50|24|10.4|8|74
Umran Malik|IND|BOWL|PACE|75|26|4|50|29|9.4|8|70
Mohit Sharma|IND|BOWL|PACE|50|112|114|95|132|8.8|12|72
Tushar Deshpande|IND|BOWL|PACE|100|36|21|85|42|9.6|10|74
Yash Dayal|IND|BOWL|PACE|100|28|0|0|28|9.6|8|76
Sandeep Sharma|IND|BOWL|PACE|75|127|48|80|137|7.9|8|76
Akash Deep|IND|BOWL|PACE|100|8|17|110|7|11.3|12|72
Umesh Yadav|IND|BOWL|PACE|200|148|172|120|144|8.5|14|68
Ishant Sharma|IND|BOWL|PACE|75|110|72|80|92|8.3|8|68
Vaibhav Arora|IND|BOWL|PACE|75|20|10|80|19|9.5|8|74
Akash Madhwal|IND|BOWL|PACE|50|13|4|60|19|9.4|8|72
Rasikh Salam|IND|BOWL|PACE|50|11|11|90|9|10.1|10|69
Yash Thakur|IND|BOWL|PACE|50|19|5|60|24|10.2|8|70
Mohsin Khan|IND|BOWL|PACE|75|24|29|110|27|8.5|10|74
Chetan Sakariya|IND|BOWL|PACE|75|19|20|85|20|8.4|8|68
Mitchell Starc|AUS|BOWL|PACE|200|41|105|100|51|8.2|22|88
Pat Cummins|AUS|BOWL|PACE|200|58|515|152|63|8.8|45|86
Kagiso Rabada|SA|BOWL|PACE|200|80|206|105|117|8.5|18|87
Trent Boult|NZ|BOWL|PACE|200|104|78|85|121|8.3|12|87
Jofra Archer|ENG|BOWL|PACE|200|40|199|152|48|7.4|30|87
Josh Hazlewood|AUS|BOWL|PACE|200|27|10|70|35|8.0|8|89
Anrich Nortje|SA|BOWL|PACE|200|46|43|100|60|9.1|8|80
Lockie Ferguson|NZ|BOWL|PACE|200|45|74|130|46|8.9|14|80
Matheesha Pathirana|SL|BOWL|PACE|200|20|0|0|34|7.9|6|85
Mustafizur Rahman|BAN|BOWL|PACE|200|57|6|40|61|8.1|6|80
Gerald Coetzee|SA|BOWL|PACE|125|10|8|80|13|10.2|16|76
Mark Wood|ENG|BOWL|PACE|200|5|12|100|11|8.1|10|80
Naveen-ul-Haq|AFG|BOWL|PACE|200|18|10|70|25|8.9|8|76
Fazalhaq Farooqi|AFG|BOWL|PACE|200|7|4|50|6|9.2|6|78
Alzarri Joseph|WI|BOWL|PACE|200|22|36|90|21|9.6|14|76
Nathan Ellis|AUS|BOWL|PACE|125|16|26|110|19|8.7|12|80
Spencer Johnson|AUS|BOWL|PACE|200|5|10|100|4|9.4|10|74
Lungi Ngidi|SA|BOWL|PACE|100|14|0|0|25|8.3|6|78
Dushmantha Chameera|SL|BOWL|PACE|75|13|6|60|9|9.7|8|72
Josh Little|IRE|BOWL|PACE|100|11|7|60|11|8.9|8|72
Reece Topley|ENG|BOWL|PACE|75|5|0|0|5|10.1|6|70
Nuwan Thushara|SL|BOWL|PACE|75|7|0|0|8|9.7|6|74
Yuzvendra Chahal|IND|BOWL|SPIN|200|160|37|50|205|7.8|6|86
Kuldeep Yadav|IND|BOWL|SPIN|200|84|163|80|87|8.0|12|89
Ravichandran Ashwin|IND|BOWL|SPIN|200|212|800|118|180|7.1|35|79
Varun Chakaravarthy|IND|BOWL|SPIN|200|71|25|50|83|7.6|6|90
Ravi Bishnoi|IND|BOWL|SPIN|200|66|22|60|66|7.8|8|83
Rahul Chahar|IND|BOWL|SPIN|100|78|101|95|75|7.7|12|75
Piyush Chawla|IND|BOWL|SPIN|50|192|624|110|192|7.9|22|70
Sai Kishore|IND|BOWL|SPIN|75|10|18|100|13|8.4|14|78
Mayank Markande|IND|BOWL|SPIN|50|37|30|80|37|8.9|10|72
Suyash Sharma|IND|BOWL|SPIN|75|13|4|40|11|8.6|6|74
Karn Sharma|IND|BOWL|SPIN|50|84|350|105|76|8.4|22|68
Amit Mishra|IND|BOWL|SPIN|50|162|381|90|174|7.4|14|66
Harpreet Brar|IND|BOWL|SPIN|50|41|220|135|25|7.9|28|74
Kumar Kartikeya|IND|BOWL|SPIN|50|12|10|60|10|8.8|8|70
Rashid Khan|AFG|BOWL|SPIN|200|121|545|160|149|6.9|48|94
Noor Ahmad|AFG|BOWL|SPIN|200|23|15|70|24|8.3|8|86
Maheesh Theekshana|SL|BOWL|SPIN|200|27|22|70|25|7.7|8|80
Adam Zampa|AUS|BOWL|SPIN|200|20|8|50|29|8.3|8|83
Mujeeb Ur Rahman|AFG|BOWL|SPIN|200|19|30|80|19|8.3|8|78
Adil Rashid|ENG|BOWL|SPIN|200|3|18|100|2|9.6|14|84
Keshav Maharaj|SA|BOWL|SPIN|75|2|0|0|2|8.5|14|77
Tabraiz Shamsi|SA|BOWL|SPIN|200|5|0|0|3|9.2|6|76
Akeal Hosein|WI|BOWL|SPIN|150|1|0|0|1|9.0|14|80
Allah Ghazanfar|AFG|BOWL|SPIN|75|0|0|0|0|7.5|8|78
`;

/** Rating that franchises and the match engine use as the single headline quality number. */
export function overall(p: Pick<Player, 'role' | 'bat' | 'bowl'>): number {
  if (p.role === 'BOWL') return p.bowl;
  if (p.role === 'AR') return Math.max(p.bat, p.bowl) * 0.6 + Math.min(p.bat, p.bowl) * 0.4 + 6;
  return p.role === 'WK' ? p.bat + 2 : p.bat;
}

/** Clearly uncapped Indian talents inside RAW so they enter the authentic Uncapped category sets. */
const UNCAPPED_IN_RAW = new Set([
  'Priyansh Arya', 'Vaibhav Suryavanshi', 'Ayush Badoni', 'Nehal Wadhera', 'Angkrish Raghuvanshi',
  'Sameer Rizvi', 'Ashutosh Sharma', 'Abdul Samad', 'Abishek Porel', 'Anuj Rawat',
  'Suyash Sharma', 'Akash Madhwal', 'Rasikh Salam', 'Yash Thakur', 'Kumar Kartikeya',
  'Harpreet Brar', 'Rahul Tewatia', 'Shahrukh Khan', 'Shashank Singh', 'Mohsin Khan',
  'Vaibhav Arora',
]);

function parseReal(): Player[] {
  return RAW.trim().split('\n').map((line, i) => {
    const [name, c, role, type, base, m, runs, sr, wk, econ, bat, bowl] = line.split('|');
    const isCapped = c !== 'IND' || !UNCAPPED_IN_RAW.has(name);
    const rawBase = Number(base);
    return {
      id: `r${i}`,
      name,
      country: COUNTRY[c],
      isOverseas: c !== 'IND',
      isCapped,
      role: role as Role,
      bowlingType: (type || undefined) as BowlingType | undefined,
      basePrice: isCapped ? rawBase : Math.min(rawBase, 50),
      stats: { matches: Number(m), runs: Number(runs), strikeRate: Number(sr), wickets: Number(wk), economy: Number(econ) },
      bat: Number(bat),
      bowl: Number(bowl),
      set: '',
    };
  });
}

const FIRST = ['Aarav', 'Vihaan', 'Kabir', 'Arjun', 'Reyansh', 'Ishaan', 'Dhruv', 'Kartik', 'Yuvraj', 'Aditya', 'Rohan', 'Samar', 'Tanmay', 'Harsh', 'Naman', 'Pranav', 'Siddharth', 'Manav', 'Kunal', 'Tejas', 'Anmol', 'Raghav', 'Varun', 'Nikhil', 'Parth', 'Jayant', 'Lakshay', 'Mihir', 'Omkar', 'Saurav'];
const LAST = ['Rathore', 'Deshmukh', 'Bhatia', 'Nair', 'Solanki', 'Chauhan', 'Menon', 'Gowda', 'Thakkar', 'Sandhu', 'Bisht', 'Kulkarni', 'Reddy', 'Jadhav', 'Saini', 'Pillai', 'Dogra', 'Mahato', 'Shekhawat', 'Barot', 'Lamba', 'Hegde', 'Tomar', 'Baruah', 'Wagh', 'Dalal', 'Rawal', 'Kashyap', 'Sodhi', 'Naik'];

const PROSPECT_PLAN: Array<[Role, BowlingType | undefined, number]> = [
  ['BAT', undefined, 22], ['WK', undefined, 10], ['AR', 'PACE', 6], ['AR', 'SPIN', 6], ['BOWL', 'PACE', 24], ['BOWL', 'SPIN', 22],
];

/** Fictional uncapped domestic prospects that give the pool enough depth for ten 18-25 player squads. */
function generateProspects(rng: Rng): Player[] {
  const used = new Set<string>();
  const out: Player[] = [];
  const between = (lo: number, hi: number) => Math.round(lo + rng() * (hi - lo));
  for (const [role, type, count] of PROSPECT_PLAN) {
    for (let i = 0; i < count; i++) {
      let name = '';
      do {
        name = `${FIRST[Math.floor(rng() * FIRST.length)]} ${LAST[Math.floor(rng() * LAST.length)]}`;
      } while (used.has(name));
      used.add(name);
      const main = between(52, 74);
      const bats = role === 'BAT' || role === 'WK';
      const bat = bats ? main : role === 'AR' ? between(50, 70) : between(6, 22);
      const bowl = role === 'BOWL' ? main : role === 'AR' ? between(50, 70) : role === 'WK' ? 5 : between(8, 20);
      const matches = between(0, 12);
      out.push({
        id: `u${out.length}`,
        name,
        country: 'India',
        isOverseas: false,
        isCapped: false,
        role,
        bowlingType: type,
        basePrice: main >= 68 ? 40 : 30,
        stats: {
          matches,
          runs: Math.round(matches * (bat / 100) * (bats ? 24 : role === 'AR' ? 14 : 3)),
          strikeRate: bat > 25 ? between(118, 160) : between(60, 100),
          wickets: bowl > 25 ? Math.round(matches * (bowl / 100) * 1.2) : 0,
          economy: bowl > 25 ? Math.round((11.2 - bowl / 22 + rng()) * 10) / 10 : 0,
        },
        bat,
        bowl,
        set: '',
      });
    }
  }
  return out;
}

export type LotTier = 'indian' | 'foreign' | 'uncapped';

export interface LotCategoryDef {
  id: string;
  label: string;
  shortLabel: string;
  tier: LotTier;
  color: string;
}

/** All 15 same-category 5-player lot buckets supported by the active 272-player pool. */
export const LOT_CATEGORY_DEFS: LotCategoryDef[] = [
  { id: 'ind-bat', label: 'Indian Batters', shortLabel: 'IND BAT', tier: 'indian', color: '#d97706' },
  { id: 'ind-wk', label: 'Indian Wicketkeepers', shortLabel: 'IND WK', tier: 'indian', color: '#eab308' },
  { id: 'ind-ar', label: 'Indian All-Rounders', shortLabel: 'IND AR', tier: 'indian', color: '#ea580c' },
  { id: 'ind-pace', label: 'Indian Fast Bowlers', shortLabel: 'IND PACE', tier: 'indian', color: '#f59e0b' },
  { id: 'ind-spin', label: 'Indian Spinners', shortLabel: 'IND SPIN', tier: 'indian', color: '#b45309' },
  { id: 'os-bat', label: 'Foreign Batters', shortLabel: 'OS BAT', tier: 'foreign', color: '#2563eb' },
  { id: 'os-wk', label: 'Foreign Wicketkeepers', shortLabel: 'OS WK', tier: 'foreign', color: '#0284c7' },
  { id: 'os-ar', label: 'Foreign All-Rounders', shortLabel: 'OS AR', tier: 'foreign', color: '#7c3aed' },
  { id: 'os-pace', label: 'Foreign Fast Bowlers', shortLabel: 'OS PACE', tier: 'foreign', color: '#4f46e5' },
  { id: 'os-spin', label: 'Foreign Spinners', shortLabel: 'OS SPIN', tier: 'foreign', color: '#9333ea' },
  { id: 'unc-bat', label: 'Uncapped Indian Batters', shortLabel: 'UNC BAT', tier: 'uncapped', color: '#059669' },
  { id: 'unc-wk', label: 'Uncapped Indian Wicketkeepers', shortLabel: 'UNC WK', tier: 'uncapped', color: '#10b981' },
  { id: 'unc-ar', label: 'Uncapped Indian All-Rounders', shortLabel: 'UNC AR', tier: 'uncapped', color: '#0d9488' },
  { id: 'unc-pace', label: 'Uncapped Indian Fast Bowlers', shortLabel: 'UNC PACE', tier: 'uncapped', color: '#0891b2' },
  { id: 'unc-spin', label: 'Uncapped Indian Spinners', shortLabel: 'UNC SPIN', tier: 'uncapped', color: '#15803d' },
];

/** LOT 1 always opens randomly with a Capped Indian marquee category (Batters, All-Rounders, Pace, or Spinners). */
export const OPENING_CATEGORY_IDS = ['ind-bat', 'ind-ar', 'ind-pace', 'ind-spin'] as const;

export function lotCategoryId(p: Pick<Player, 'isCapped' | 'isOverseas' | 'role' | 'bowlingType'>): string {
  const prefix = !p.isCapped ? 'unc' : p.isOverseas ? 'os' : 'ind';
  const role = p.role === 'BOWL' ? (p.bowlingType === 'SPIN' ? 'spin' : 'pace') : p.role.toLowerCase();
  return `${prefix}-${role}`;
}

/** Builds the full shuffled 272-player pool (182 real + 90 domestic uncapped) for wheel-driven 5-player random lots. */
export function buildUnassignedPool(seed: number): Player[] {
  const rng = makeRng(seed);
  const all = [...parseReal(), ...generateProspects(rng)];
  return shuffle(all, rng);
}

/** Slice a bucket into balanced lots of 5 players (folding a lone leftover player into the previous lot). */
function chunkIntoFive(players: Player[]): Player[][] {
  const chunks: Player[][] = [];
  let i = 0;
  while (i < players.length) {
    const left = players.length - i;
    if (left === 6) {
      chunks.push(players.slice(i, i + 6));
      break;
    }
    chunks.push(players.slice(i, i + 5));
    i += 5;
  }
  return chunks;
}

/**
 * Generates a full pre-ordered random 5-player lot sequence starting with a random Capped Indian
 * marquee category (Bat / Bowl / AR), then shuffled remaining categories with cooldown spacing
 * and purely random players inside every lot of 5.
 */
export function buildAuctionPool(seed: number): Player[] {
  const rng = makeRng(seed);
  const unassigned = buildUnassignedPool(seed);
  const byCat = new Map<string, Player[][]>();
  for (const def of LOT_CATEGORY_DEFS) {
    const matching = shuffle(unassigned.filter((p) => lotCategoryId(p) === def.id), rng);
    if (matching.length) byCat.set(def.id, chunkIntoFive(matching));
  }

  const order: Player[] = [];
  const recent: string[] = [];
  let lotNum = 0;

  const takeCat = (catId: string) => {
    const chunks = byCat.get(catId);
    const batch = chunks?.shift();
    if (!batch?.length) return;
    if (!chunks?.length) byCat.delete(catId);
    lotNum++;
    const def = LOT_CATEGORY_DEFS.find((d) => d.id === catId)!;
    const setCode = `LOT ${lotNum}`;
    const set = def.label;
    for (const p of shuffle(batch, rng)) order.push({ ...p, set, setCode });
    recent.push(catId);
  };

  // Start LOT 1 with a random Capped Indian Batters / All-Rounders / Fast Bowlers / Spinners lot.
  const openers = OPENING_CATEGORY_IDS.filter((id) => byCat.has(id));
  if (openers.length) takeCat(openers[Math.floor(rng() * openers.length)]);

  // Remaining lots: random unbiased order honoring a 4-category cooldown (shrinking only when forced).
  while (byCat.size > 0) {
    const allLeft = [...byCat.keys()];
    let eligible: string[] = [];
    for (let gap = 4; gap >= 0; gap--) {
      const blocked = new Set(gap > 0 ? recent.slice(-gap) : []);
      eligible = allLeft.filter((id) => !blocked.has(id));
      if (eligible.length > 0) break;
    }
    takeCat(eligible[Math.floor(rng() * eligible.length)]);
  }
  return order;
}
