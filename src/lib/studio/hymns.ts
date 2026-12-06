/**
 * The hymn book: well-loved hymns whose words are in the public domain (their writers died long ago),
 * ready to add to a school's songs in one click. Lyrics use the song format: "Verse 1", "Chorus"…
 * headings, and a bare "Chorus" heading repeats the chorus.
 */
export type Hymn = { title: string; author: string; lyrics: string };

const h = (title: string, author: string, ...parts: string[]): Hymn => ({ title, author, lyrics: parts.join("\n\n") });
const v = (n: number, text: string) => `Verse ${n}\n${text}`;
const C = "Chorus";
const chorus = (text: string) => `Chorus\n${text}`;

export const HYMNS: Hymn[] = [
  h("Amazing Grace", "John Newton (1779)",
    v(1, "Amazing grace! How sweet the sound\nThat saved a wretch like me!\nI once was lost, but now am found;\nWas blind, but now I see."),
    v(2, "'Twas grace that taught my heart to fear,\nAnd grace my fears relieved;\nHow precious did that grace appear\nThe hour I first believed."),
    v(3, "Through many dangers, toils and snares,\nI have already come;\n'Tis grace hath brought me safe thus far,\nAnd grace will lead me home."),
    v(4, "The Lord has promised good to me,\nHis word my hope secures;\nHe will my shield and portion be,\nAs long as life endures."),
    v(5, "When we've been there ten thousand years,\nBright shining as the sun,\nWe've no less days to sing God's praise\nThan when we'd first begun.")),

  h("Holy, Holy, Holy", "Reginald Heber (1826)",
    v(1, "Holy, holy, holy! Lord God Almighty!\nEarly in the morning our song shall rise to Thee;\nHoly, holy, holy, merciful and mighty!\nGod in three Persons, blessed Trinity!"),
    v(2, "Holy, holy, holy! All the saints adore Thee,\nCasting down their golden crowns around the glassy sea;\nCherubim and seraphim falling down before Thee,\nWho wert, and art, and evermore shalt be."),
    v(3, "Holy, holy, holy! Though the darkness hide Thee,\nThough the eye of sinful man Thy glory may not see;\nOnly Thou art holy; there is none beside Thee,\nPerfect in power, in love, and purity."),
    v(4, "Holy, holy, holy! Lord God Almighty!\nAll Thy works shall praise Thy name, in earth, and sky, and sea;\nHoly, holy, holy, merciful and mighty!\nGod in three Persons, blessed Trinity!")),

  h("Abide with Me", "Henry F. Lyte (1847)",
    v(1, "Abide with me; fast falls the eventide;\nThe darkness deepens; Lord, with me abide.\nWhen other helpers fail and comforts flee,\nHelp of the helpless, O abide with me."),
    v(2, "Swift to its close ebbs out life's little day;\nEarth's joys grow dim; its glories pass away;\nChange and decay in all around I see;\nO Thou who changest not, abide with me."),
    v(3, "I need Thy presence every passing hour.\nWhat but Thy grace can foil the tempter's power?\nWho, like Thyself, my guide and stay can be?\nThrough cloud and sunshine, Lord, abide with me."),
    v(4, "I fear no foe, with Thee at hand to bless;\nIlls have no weight, and tears no bitterness.\nWhere is death's sting? Where, grave, thy victory?\nI triumph still, if Thou abide with me."),
    v(5, "Hold Thou Thy cross before my closing eyes;\nShine through the gloom and point me to the skies.\nHeaven's morning breaks, and earth's vain shadows flee;\nIn life, in death, O Lord, abide with me.")),

  h("What a Friend We Have in Jesus", "Joseph M. Scriven (1855)",
    v(1, "What a friend we have in Jesus,\nAll our sins and griefs to bear!\nWhat a privilege to carry\nEverything to God in prayer!\nO what peace we often forfeit,\nO what needless pain we bear,\nAll because we do not carry\nEverything to God in prayer!"),
    v(2, "Have we trials and temptations?\nIs there trouble anywhere?\nWe should never be discouraged;\nTake it to the Lord in prayer.\nCan we find a friend so faithful\nWho will all our sorrows share?\nJesus knows our every weakness;\nTake it to the Lord in prayer."),
    v(3, "Are we weak and heavy laden,\nCumbered with a load of care?\nPrecious Saviour, still our refuge;\nTake it to the Lord in prayer.\nDo thy friends despise, forsake thee?\nTake it to the Lord in prayer!\nIn His arms He'll take and shield thee;\nThou wilt find a solace there.")),

  h("Blessed Assurance", "Fanny J. Crosby (1873)",
    v(1, "Blessed assurance, Jesus is mine!\nO what a foretaste of glory divine!\nHeir of salvation, purchase of God,\nBorn of His Spirit, washed in His blood."),
    chorus("This is my story, this is my song,\nPraising my Saviour all the day long;\nThis is my story, this is my song,\nPraising my Saviour all the day long."),
    v(2, "Perfect submission, perfect delight,\nVisions of rapture now burst on my sight;\nAngels descending bring from above\nEchoes of mercy, whispers of love."),
    C,
    v(3, "Perfect submission, all is at rest;\nI in my Saviour am happy and blest,\nWatching and waiting, looking above,\nFilled with His goodness, lost in His love."),
    C),

  h("It Is Well with My Soul", "Horatio G. Spafford (1873)",
    v(1, "When peace like a river attendeth my way,\nWhen sorrows like sea billows roll;\nWhatever my lot, Thou hast taught me to say,\nIt is well, it is well with my soul."),
    chorus("It is well with my soul,\nIt is well, it is well with my soul."),
    v(2, "Though Satan should buffet, though trials should come,\nLet this blest assurance control,\nThat Christ has regarded my helpless estate,\nAnd hath shed His own blood for my soul."),
    C,
    v(3, "My sin, oh, the bliss of this glorious thought!\nMy sin, not in part but the whole,\nIs nailed to the cross, and I bear it no more,\nPraise the Lord, praise the Lord, O my soul!"),
    C,
    v(4, "And Lord, haste the day when my faith shall be sight,\nThe clouds be rolled back as a scroll;\nThe trump shall resound, and the Lord shall descend,\nEven so, it is well with my soul."),
    C),

  h("Rock of Ages", "Augustus M. Toplady (1776)",
    v(1, "Rock of Ages, cleft for me,\nLet me hide myself in Thee;\nLet the water and the blood,\nFrom Thy wounded side which flowed,\nBe of sin the double cure;\nSave from wrath and make me pure."),
    v(2, "Not the labours of my hands\nCan fulfil Thy law's demands;\nCould my zeal no respite know,\nCould my tears forever flow,\nAll for sin could not atone;\nThou must save, and Thou alone."),
    v(3, "Nothing in my hand I bring,\nSimply to the cross I cling;\nNaked, come to Thee for dress;\nHelpless, look to Thee for grace;\nFoul, I to the fountain fly;\nWash me, Saviour, or I die."),
    v(4, "While I draw this fleeting breath,\nWhen mine eyes shall close in death,\nWhen I soar to worlds unknown,\nSee Thee on Thy judgment throne,\nRock of Ages, cleft for me,\nLet me hide myself in Thee.")),

  h("O God, Our Help in Ages Past", "Isaac Watts (1719)",
    v(1, "O God, our help in ages past,\nOur hope for years to come,\nOur shelter from the stormy blast,\nAnd our eternal home."),
    v(2, "Under the shadow of Thy throne\nThy saints have dwelt secure;\nSufficient is Thine arm alone,\nAnd our defence is sure."),
    v(3, "Before the hills in order stood,\nOr earth received her frame,\nFrom everlasting Thou art God,\nTo endless years the same."),
    v(4, "A thousand ages in Thy sight\nAre like an evening gone;\nShort as the watch that ends the night\nBefore the rising sun."),
    v(5, "O God, our help in ages past,\nOur hope for years to come,\nBe Thou our guide while life shall last,\nAnd our eternal home.")),

  h("When I Survey the Wondrous Cross", "Isaac Watts (1707)",
    v(1, "When I survey the wondrous cross\nOn which the Prince of glory died,\nMy richest gain I count but loss,\nAnd pour contempt on all my pride."),
    v(2, "Forbid it, Lord, that I should boast,\nSave in the death of Christ my God!\nAll the vain things that charm me most,\nI sacrifice them to His blood."),
    v(3, "See, from His head, His hands, His feet,\nSorrow and love flow mingled down!\nDid e'er such love and sorrow meet,\nOr thorns compose so rich a crown?"),
    v(4, "Were the whole realm of nature mine,\nThat were a present far too small;\nLove so amazing, so divine,\nDemands my soul, my life, my all.")),

  h("Joy to the World", "Isaac Watts (1719)",
    v(1, "Joy to the world! The Lord is come;\nLet earth receive her King;\nLet every heart prepare Him room,\nAnd heaven and nature sing,\nAnd heaven and nature sing,\nAnd heaven, and heaven, and nature sing."),
    v(2, "Joy to the earth! The Saviour reigns;\nLet men their songs employ;\nWhile fields and floods, rocks, hills and plains\nRepeat the sounding joy,\nRepeat the sounding joy,\nRepeat, repeat the sounding joy."),
    v(3, "He rules the world with truth and grace,\nAnd makes the nations prove\nThe glories of His righteousness,\nAnd wonders of His love,\nAnd wonders of His love,\nAnd wonders, wonders of His love.")),

  h("Crown Him with Many Crowns", "Matthew Bridges (1851) and Godfrey Thring (1874)",
    v(1, "Crown Him with many crowns,\nThe Lamb upon His throne;\nHark! how the heavenly anthem drowns\nAll music but its own.\nAwake, my soul, and sing\nOf Him who died for thee,\nAnd hail Him as thy matchless King\nThrough all eternity."),
    v(2, "Crown Him the Lord of life,\nWho triumphed o'er the grave,\nAnd rose victorious in the strife\nFor those He came to save.\nHis glories now we sing,\nWho died, and rose on high,\nWho died eternal life to bring,\nAnd lives that death may die."),
    v(3, "Crown Him the Lord of love;\nBehold His hands and side,\nRich wounds, yet visible above,\nIn beauty glorified.\nAll hail, Redeemer, hail!\nFor Thou hast died for me;\nThy praise and glory shall not fail\nThroughout eternity.")),

  h("All Hail the Power of Jesus' Name", "Edward Perronet (1779)",
    v(1, "All hail the power of Jesus' name!\nLet angels prostrate fall;\nBring forth the royal diadem,\nAnd crown Him Lord of all.\nBring forth the royal diadem,\nAnd crown Him Lord of all."),
    v(2, "Ye chosen seed of Israel's race,\nYe ransomed from the fall,\nHail Him who saves you by His grace,\nAnd crown Him Lord of all.\nHail Him who saves you by His grace,\nAnd crown Him Lord of all."),
    v(3, "Let every kindred, every tribe,\nOn this terrestrial ball,\nTo Him all majesty ascribe,\nAnd crown Him Lord of all.\nTo Him all majesty ascribe,\nAnd crown Him Lord of all."),
    v(4, "O that with yonder sacred throng\nWe at His feet may fall!\nWe'll join the everlasting song,\nAnd crown Him Lord of all.\nWe'll join the everlasting song,\nAnd crown Him Lord of all.")),

  h("Praise to the Lord, the Almighty", "Joachim Neander, tr. Catherine Winkworth (1863)",
    v(1, "Praise to the Lord, the Almighty, the King of creation!\nO my soul, praise Him, for He is thy health and salvation!\nAll ye who hear,\nNow to His temple draw near;\nPraise Him in glad adoration!"),
    v(2, "Praise to the Lord, who o'er all things so wondrously reigneth,\nShelters thee under His wings, yea, so gently sustaineth!\nHast thou not seen\nHow thy desires e'er have been\nGranted in what He ordaineth?"),
    v(3, "Praise to the Lord, who doth prosper thy work and defend thee;\nSurely His goodness and mercy here daily attend thee.\nPonder anew\nWhat the Almighty can do,\nIf with His love He befriend thee."),
    v(4, "Praise to the Lord! O let all that is in me adore Him!\nAll that hath life and breath, come now with praises before Him.\nLet the Amen\nSound from His people again;\nGladly for aye we adore Him.")),

  h("Guide Me, O Thou Great Jehovah", "William Williams, tr. Peter Williams (1771)",
    v(1, "Guide me, O Thou great Jehovah,\nPilgrim through this barren land;\nI am weak, but Thou art mighty;\nHold me with Thy powerful hand.\nBread of heaven, bread of heaven,\nFeed me till I want no more;\nFeed me till I want no more."),
    v(2, "Open now the crystal fountain,\nWhence the healing stream doth flow;\nLet the fire and cloudy pillar\nLead me all my journey through.\nStrong Deliverer, strong Deliverer,\nBe Thou still my strength and shield;\nBe Thou still my strength and shield."),
    v(3, "When I tread the verge of Jordan,\nBid my anxious fears subside;\nDeath of death and hell's destruction,\nLand me safe on Canaan's side.\nSongs of praises, songs of praises,\nI will ever give to Thee;\nI will ever give to Thee.")),

  h("To God Be the Glory", "Fanny J. Crosby (1875)",
    v(1, "To God be the glory, great things He hath done;\nSo loved He the world that He gave us His Son,\nWho yielded His life an atonement for sin,\nAnd opened the life gate that all may go in."),
    chorus("Praise the Lord, praise the Lord,\nLet the earth hear His voice!\nPraise the Lord, praise the Lord,\nLet the people rejoice!\nO come to the Father, through Jesus the Son,\nAnd give Him the glory, great things He hath done."),
    v(2, "O perfect redemption, the purchase of blood,\nTo every believer the promise of God;\nThe vilest offender who truly believes,\nThat moment from Jesus a pardon receives."),
    C,
    v(3, "Great things He hath taught us, great things He hath done,\nAnd great our rejoicing through Jesus the Son;\nBut purer, and higher, and greater will be\nOur wonder, our transport, when Jesus we see."),
    C),

  h("Pass Me Not, O Gentle Saviour", "Fanny J. Crosby (1868)",
    v(1, "Pass me not, O gentle Saviour,\nHear my humble cry;\nWhile on others Thou art calling,\nDo not pass me by."),
    chorus("Saviour, Saviour,\nHear my humble cry;\nWhile on others Thou art calling,\nDo not pass me by."),
    v(2, "Let me at Thy throne of mercy\nFind a sweet relief;\nKneeling there in deep contrition,\nHelp my unbelief."),
    C,
    v(3, "Trusting only in Thy merit,\nWould I seek Thy face;\nHeal my wounded, broken spirit,\nSave me by Thy grace."),
    C,
    v(4, "Thou the spring of all my comfort,\nMore than life to me,\nWhom have I on earth beside Thee?\nWhom in heaven but Thee?"),
    C),

  h("Count Your Blessings", "Johnson Oatman Jr. (1897)",
    v(1, "When upon life's billows you are tempest-tossed,\nWhen you are discouraged, thinking all is lost,\nCount your many blessings, name them one by one,\nAnd it will surprise you what the Lord hath done."),
    chorus("Count your blessings, name them one by one;\nCount your blessings, see what God hath done!\nCount your blessings, name them one by one,\nAnd it will surprise you what the Lord hath done."),
    v(2, "Are you ever burdened with a load of care?\nDoes the cross seem heavy you are called to bear?\nCount your many blessings, every doubt will fly,\nAnd you will keep singing as the days go by."),
    C,
    v(3, "So, amid the conflict whether great or small,\nDo not be disheartened, God is over all;\nCount your many blessings, angels will attend,\nHelp and comfort give you to your journey's end."),
    C),

  h("Trust and Obey", "John H. Sammis (1887)",
    v(1, "When we walk with the Lord\nIn the light of His Word,\nWhat a glory He sheds on our way!\nWhile we do His good will,\nHe abides with us still,\nAnd with all who will trust and obey."),
    chorus("Trust and obey, for there's no other way\nTo be happy in Jesus, but to trust and obey."),
    v(2, "Not a shadow can rise,\nNot a cloud in the skies,\nBut His smile quickly drives it away;\nNot a doubt or a fear,\nNot a sigh or a tear,\nCan abide while we trust and obey."),
    C,
    v(3, "But we never can prove\nThe delights of His love\nUntil all on the altar we lay;\nFor the favour He shows,\nAnd the joy He bestows,\nAre for them who will trust and obey."),
    C),

  h("Standing on the Promises", "R. Kelso Carter (1886)",
    v(1, "Standing on the promises of Christ my King,\nThrough eternal ages let His praises ring;\nGlory in the highest, I will shout and sing,\nStanding on the promises of God."),
    chorus("Standing, standing,\nStanding on the promises of God my Saviour;\nStanding, standing,\nI'm standing on the promises of God."),
    v(2, "Standing on the promises that cannot fail,\nWhen the howling storms of doubt and fear assail,\nBy the living Word of God I shall prevail,\nStanding on the promises of God."),
    C,
    v(3, "Standing on the promises I now can see\nPerfect, present cleansing in the blood for me;\nStanding in the liberty where Christ makes free,\nStanding on the promises of God."),
    C),

  h("Onward, Christian Soldiers", "Sabine Baring-Gould (1865)",
    v(1, "Onward, Christian soldiers, marching as to war,\nWith the cross of Jesus going on before.\nChrist, the royal Master, leads against the foe;\nForward into battle see His banners go!"),
    chorus("Onward, Christian soldiers, marching as to war,\nWith the cross of Jesus going on before."),
    v(2, "At the sign of triumph Satan's host doth flee;\nOn, then, Christian soldiers, on to victory!\nHell's foundations quiver at the shout of praise;\nBrothers, lift your voices, loud your anthems raise!"),
    C,
    v(3, "Like a mighty army moves the church of God;\nBrothers, we are treading where the saints have trod.\nWe are not divided, all one body we,\nOne in hope and doctrine, one in charity."),
    C),

  h("Jesus Loves Me", "Anna B. Warner (1860)",
    v(1, "Jesus loves me! This I know,\nFor the Bible tells me so;\nLittle ones to Him belong;\nThey are weak, but He is strong."),
    chorus("Yes, Jesus loves me!\nYes, Jesus loves me!\nYes, Jesus loves me!\nThe Bible tells me so."),
    v(2, "Jesus loves me! He who died\nHeaven's gate to open wide;\nHe will wash away my sin,\nLet His little child come in."),
    C,
    v(3, "Jesus loves me! He will stay\nClose beside me all the way;\nIf I love Him when I die\nHe will take me home on high."),
    C),

  h("Nearer, My God, to Thee", "Sarah F. Adams (1841)",
    v(1, "Nearer, my God, to Thee, nearer to Thee!\nE'en though it be a cross that raiseth me,\nStill all my song shall be,\nNearer, my God, to Thee,\nNearer, my God, to Thee, nearer to Thee!"),
    v(2, "Though like the wanderer, the sun gone down,\nDarkness be over me, my rest a stone;\nYet in my dreams I'd be\nNearer, my God, to Thee,\nNearer, my God, to Thee, nearer to Thee!"),
    v(3, "There let the way appear, steps unto heaven;\nAll that Thou sendest me, in mercy given;\nAngels to beckon me\nNearer, my God, to Thee,\nNearer, my God, to Thee, nearer to Thee!")),

  h("I Surrender All", "Judson W. Van DeVenter (1896)",
    v(1, "All to Jesus I surrender,\nAll to Him I freely give;\nI will ever love and trust Him,\nIn His presence daily live."),
    chorus("I surrender all, I surrender all;\nAll to Thee, my blessed Saviour,\nI surrender all."),
    v(2, "All to Jesus I surrender,\nHumbly at His feet I bow,\nWorldly pleasures all forsaken;\nTake me, Jesus, take me now."),
    C,
    v(3, "All to Jesus I surrender,\nMake me, Saviour, wholly Thine;\nLet me feel the Holy Spirit,\nTruly know that Thou art mine."),
    C,
    v(4, "All to Jesus I surrender,\nLord, I give myself to Thee;\nFill me with Thy love and power,\nLet Thy blessing fall on me."),
    C),

  h("Be Thou My Vision", "Irish, tr. Mary Byrne (1905), versed by Eleanor Hull (1912)",
    v(1, "Be Thou my vision, O Lord of my heart;\nNaught be all else to me, save that Thou art;\nThou my best thought, by day or by night,\nWaking or sleeping, Thy presence my light."),
    v(2, "Be Thou my wisdom, and Thou my true word;\nI ever with Thee and Thou with me, Lord;\nThou my great Father, and I Thy true son;\nThou in me dwelling, and I with Thee one."),
    v(3, "Riches I heed not, nor man's empty praise,\nThou mine inheritance, now and always;\nThou and Thou only, first in my heart,\nHigh King of heaven, my treasure Thou art."),
    v(4, "High King of heaven, my victory won,\nMay I reach heaven's joys, O bright heaven's Sun!\nHeart of my own heart, whatever befall,\nStill be my vision, O Ruler of all.")),

  h("Joyful, Joyful, We Adore Thee", "Henry van Dyke (1907)",
    v(1, "Joyful, joyful, we adore Thee,\nGod of glory, Lord of love;\nHearts unfold like flowers before Thee,\nOpening to the sun above.\nMelt the clouds of sin and sadness;\nDrive the dark of doubt away;\nGiver of immortal gladness,\nFill us with the light of day!"),
    v(2, "All Thy works with joy surround Thee,\nEarth and heaven reflect Thy rays,\nStars and angels sing around Thee,\nCenter of unbroken praise.\nField and forest, vale and mountain,\nFlowery meadow, flashing sea,\nSinging bird and flowing fountain\nCall us to rejoice in Thee."),
    v(3, "Mortals, join the happy chorus,\nWhich the morning stars began;\nFather love is reigning o'er us,\nBrother love binds man to man.\nEver singing, march we onward,\nVictors in the midst of strife,\nJoyful music leads us sunward\nIn the triumph song of life.")),

  h("All Things Bright and Beautiful", "Cecil F. Alexander (1848)",
    chorus("All things bright and beautiful,\nAll creatures great and small,\nAll things wise and wonderful,\nThe Lord God made them all."),
    v(1, "Each little flower that opens,\nEach little bird that sings,\nHe made their glowing colours,\nHe made their tiny wings."),
    C,
    v(2, "The purple-headed mountain,\nThe river running by,\nThe sunset and the morning\nThat brightens up the sky."),
    C,
    v(3, "He gave us eyes to see them,\nAnd lips that we might tell\nHow great is God Almighty,\nWho has made all things well."),
    C)
];

/** True when the school's songs already hold this hymn (same title, ignoring case and punctuation). */
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export const sameTitle = (a: string, b: string) => norm(a) === norm(b);
