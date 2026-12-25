// The hand-rated player list that the data-driven pool replaced (src/data/players.ts before
// the hyper-realism round). Its career figures were approximations and are gone; what is kept
// is the judgement in it: role, bowling type and the 0-99 batting and bowling ratings, which
// reflect international form that IPL ball-by-ball data cannot see. build-players.mjs uses
// these as the prior that real IPL performance is blended with, and keeps these spellings as
// display names so that keys (photographs, profiles) stay stable.
//
// Name|Country|Role|BowlingType|Base price (lakh)|bat|bowl

const RAW = `
Virat Kohli|IND|BAT||200|95|15
Rohit Sharma|IND|BAT||200|88|18
Shubman Gill|IND|BAT||200|90|10
Suryakumar Yadav|IND|BAT||200|93|12
Yashasvi Jaiswal|IND|BAT||200|90|14
Ruturaj Gaikwad|IND|BAT||200|87|10
Shreyas Iyer|IND|BAT||200|87|12
Tilak Varma|IND|BAT||150|85|20
Rinku Singh|IND|BAT||150|82|10
Sai Sudharsan|IND|BAT||150|86|10
Abhishek Sharma|IND|BAT||200|88|30
Rajat Patidar|IND|BAT||150|82|10
Ajinkya Rahane|IND|BAT||100|74|10
Devdutt Padikkal|IND|BAT||100|74|10
Prithvi Shaw|IND|BAT||75|72|10
Mayank Agarwal|IND|BAT||100|72|10
Manish Pandey|IND|BAT||75|68|10
Rahul Tripathi|IND|BAT||75|72|12
Nitish Rana|IND|BAT||100|75|28
Shashank Singh|IND|BAT||75|78|18
Karun Nair|IND|BAT||50|72|10
Ayush Badoni|IND|BAT||50|73|22
Nehal Wadhera|IND|BAT||50|74|14
Angkrish Raghuvanshi|IND|BAT||50|73|10
Priyansh Arya|IND|BAT||50|78|10
Vaibhav Suryavanshi|IND|BAT||50|77|10
Sameer Rizvi|IND|BAT||50|68|12
Abdul Samad|IND|BAT||50|71|16
Ashutosh Sharma|IND|BAT||50|73|12
Shahrukh Khan|IND|BAT||50|72|16
Travis Head|AUS|BAT||200|91|24
David Warner|AUS|BAT||200|80|10
Faf du Plessis|SA|BAT||200|80|10
David Miller|SA|BAT||150|82|10
Shimron Hetmyer|WI|BAT||150|80|10
Tim David|AUS|BAT||200|83|18
Harry Brook|ENG|BAT||200|80|12
Kane Williamson|NZ|BAT||200|76|14
Aiden Markram|SA|BAT||200|80|30
Jake Fraser-McGurk|AUS|BAT||150|77|10
Rovman Powell|WI|BAT||150|74|16
Devon Conway|NZ|BAT||200|81|10
Rilee Rossouw|SA|BAT||150|75|10
Dewald Brevis|SA|BAT||75|79|18
Tristan Stubbs|SA|BAT||150|81|16
Steve Smith|AUS|BAT||200|74|12
Finn Allen|NZ|BAT||150|77|10
Pathum Nissanka|SL|BAT||100|76|10
Rishabh Pant|IND|WK||200|89|5
KL Rahul|IND|WK||200|89|5
Sanju Samson|IND|WK||200|87|5
Ishan Kishan|IND|WK||200|82|5
MS Dhoni|IND|WK||200|76|5
Dhruv Jurel|IND|WK||100|78|5
Jitesh Sharma|IND|WK||100|78|5
KS Bharat|IND|WK||75|64|5
Prabhsimran Singh|IND|WK||100|78|5
Abishek Porel|IND|WK||75|74|5
Anuj Rawat|IND|WK||50|64|5
Jos Buttler|ENG|WK||200|92|5
Heinrich Klaasen|SA|WK||200|92|5
Quinton de Kock|SA|WK||200|84|5
Nicholas Pooran|WI|WK||200|90|5
Phil Salt|ENG|WK||200|88|5
Jonny Bairstow|ENG|WK||200|80|5
Rahmanullah Gurbaz|AFG|WK||200|78|5
Josh Inglis|AUS|WK||200|82|5
Ryan Rickelton|SA|WK||100|80|5
Shai Hope|WI|WK||125|76|5
Tim Seifert|NZ|WK||125|73|5
Hardik Pandya|IND|AR|PACE|200|86|76
Ravindra Jadeja|IND|AR|SPIN|200|80|82
Axar Patel|IND|AR|SPIN|200|78|83
Washington Sundar|IND|AR|SPIN|200|68|76
Shivam Dube|IND|AR|PACE|200|82|35
Krunal Pandya|IND|AR|SPIN|200|72|77
Nitish Kumar Reddy|IND|AR|PACE|150|78|58
Venkatesh Iyer|IND|AR|PACE|200|79|35
Riyan Parag|IND|AR|SPIN|150|81|42
Shardul Thakur|IND|AR|PACE|200|52|74
Deepak Hooda|IND|AR|SPIN|75|66|40
Vijay Shankar|IND|AR|PACE|75|66|44
Rahul Tewatia|IND|AR|SPIN|100|72|52
Shahbaz Ahmed|IND|AR|SPIN|75|64|62
Ramandeep Singh|IND|AR|PACE|75|72|40
Andre Russell|WI|AR|PACE|200|86|76
Sunil Narine|WI|AR|SPIN|200|80|90
Glenn Maxwell|AUS|AR|SPIN|200|83|58
Marcus Stoinis|AUS|AR|PACE|200|82|58
Cameron Green|AUS|AR|PACE|200|80|68
Mitchell Marsh|AUS|AR|PACE|200|82|64
Sam Curran|ENG|AR|PACE|200|74|74
Liam Livingstone|ENG|AR|SPIN|200|80|50
Rachin Ravindra|NZ|AR|SPIN|150|78|48
Marco Jansen|SA|AR|PACE|125|60|80
Will Jacks|ENG|AR|SPIN|200|80|45
Moeen Ali|ENG|AR|SPIN|200|72|68
Mitchell Santner|NZ|AR|SPIN|200|55|78
Azmatullah Omarzai|AFG|AR|PACE|150|70|70
Mohammad Nabi|AFG|AR|SPIN|150|66|70
Romario Shepherd|WI|AR|PACE|150|72|62
Jason Holder|WI|AR|PACE|200|58|74
Daryl Mitchell|NZ|AR|PACE|200|80|40
Ben Stokes|ENG|AR|PACE|200|80|66
Wanindu Hasaranga|SL|AR|SPIN|200|58|84
Shakib Al Hasan|BAN|AR|SPIN|100|62|74
Glenn Phillips|NZ|AR|SPIN|200|78|40
Kyle Mayers|WI|AR|PACE|150|76|40
Jasprit Bumrah|IND|BOWL|PACE|200|12|97
Mohammed Shami|IND|BOWL|PACE|200|10|84
Mohammed Siraj|IND|BOWL|PACE|200|10|84
Arshdeep Singh|IND|BOWL|PACE|200|10|87
Bhuvneshwar Kumar|IND|BOWL|PACE|200|20|82
Deepak Chahar|IND|BOWL|PACE|200|22|78
Harshal Patel|IND|BOWL|PACE|200|24|80
T Natarajan|IND|BOWL|PACE|200|8|80
Avesh Khan|IND|BOWL|PACE|200|10|78
Prasidh Krishna|IND|BOWL|PACE|200|8|82
Mayank Yadav|IND|BOWL|PACE|200|6|78
Harshit Rana|IND|BOWL|PACE|150|18|80
Khaleel Ahmed|IND|BOWL|PACE|200|8|79
Mukesh Kumar|IND|BOWL|PACE|200|8|74
Umran Malik|IND|BOWL|PACE|75|8|70
Mohit Sharma|IND|BOWL|PACE|50|12|72
Tushar Deshpande|IND|BOWL|PACE|100|10|74
Yash Dayal|IND|BOWL|PACE|100|8|76
Sandeep Sharma|IND|BOWL|PACE|75|8|76
Akash Deep|IND|BOWL|PACE|100|12|72
Umesh Yadav|IND|BOWL|PACE|200|14|68
Ishant Sharma|IND|BOWL|PACE|75|8|68
Vaibhav Arora|IND|BOWL|PACE|75|8|74
Akash Madhwal|IND|BOWL|PACE|50|8|72
Rasikh Salam|IND|BOWL|PACE|50|10|69
Yash Thakur|IND|BOWL|PACE|50|8|70
Mohsin Khan|IND|BOWL|PACE|75|10|74
Chetan Sakariya|IND|BOWL|PACE|75|8|68
Mitchell Starc|AUS|BOWL|PACE|200|22|88
Pat Cummins|AUS|BOWL|PACE|200|45|86
Kagiso Rabada|SA|BOWL|PACE|200|18|87
Trent Boult|NZ|BOWL|PACE|200|12|87
Jofra Archer|ENG|BOWL|PACE|200|30|87
Josh Hazlewood|AUS|BOWL|PACE|200|8|89
Anrich Nortje|SA|BOWL|PACE|200|8|80
Lockie Ferguson|NZ|BOWL|PACE|200|14|80
Matheesha Pathirana|SL|BOWL|PACE|200|6|85
Mustafizur Rahman|BAN|BOWL|PACE|200|6|80
Gerald Coetzee|SA|BOWL|PACE|125|16|76
Mark Wood|ENG|BOWL|PACE|200|10|80
Naveen-ul-Haq|AFG|BOWL|PACE|200|8|76
Fazalhaq Farooqi|AFG|BOWL|PACE|200|6|78
Alzarri Joseph|WI|BOWL|PACE|200|14|76
Nathan Ellis|AUS|BOWL|PACE|125|12|80
Spencer Johnson|AUS|BOWL|PACE|200|10|74
Lungi Ngidi|SA|BOWL|PACE|100|6|78
Dushmantha Chameera|SL|BOWL|PACE|75|8|72
Josh Little|IRE|BOWL|PACE|100|8|72
Reece Topley|ENG|BOWL|PACE|75|6|70
Nuwan Thushara|SL|BOWL|PACE|75|6|74
Yuzvendra Chahal|IND|BOWL|SPIN|200|6|86
Kuldeep Yadav|IND|BOWL|SPIN|200|12|89
Ravichandran Ashwin|IND|BOWL|SPIN|200|35|79
Varun Chakaravarthy|IND|BOWL|SPIN|200|6|90
Ravi Bishnoi|IND|BOWL|SPIN|200|8|83
Rahul Chahar|IND|BOWL|SPIN|100|12|75
Piyush Chawla|IND|BOWL|SPIN|50|22|70
Sai Kishore|IND|BOWL|SPIN|75|14|78
Mayank Markande|IND|BOWL|SPIN|50|10|72
Suyash Sharma|IND|BOWL|SPIN|75|6|74
Karn Sharma|IND|BOWL|SPIN|50|22|68
Amit Mishra|IND|BOWL|SPIN|50|14|66
Harpreet Brar|IND|BOWL|SPIN|50|28|74
Kumar Kartikeya|IND|BOWL|SPIN|50|8|70
Rashid Khan|AFG|BOWL|SPIN|200|48|94
Noor Ahmad|AFG|BOWL|SPIN|200|8|86
Maheesh Theekshana|SL|BOWL|SPIN|200|8|80
Adam Zampa|AUS|BOWL|SPIN|200|8|83
Mujeeb Ur Rahman|AFG|BOWL|SPIN|200|8|78
Adil Rashid|ENG|BOWL|SPIN|200|14|84
Keshav Maharaj|SA|BOWL|SPIN|75|14|77
Tabraiz Shamsi|SA|BOWL|SPIN|200|6|76
Akeal Hosein|WI|BOWL|SPIN|150|14|80
Allah Ghazanfar|AFG|BOWL|SPIN|75|8|78
`;

/** @returns {{ name: string, country: string, role: 'BAT'|'WK'|'AR'|'BOWL', bowlingType: 'PACE'|'SPIN'|'', basePrice: number, bat: number, bowl: number }[]} */
export function legacyRatings() {
  return RAW.trim()
    .split('\n')
    .map((line) => {
      const [name, country, role, bowlingType, basePrice, bat, bowl] = line.split('|');
      return { name, country, role, bowlingType, basePrice: Number(basePrice), bat: Number(bat), bowl: Number(bowl) };
    });
}
