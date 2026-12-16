// Hand-checked Hindi spellings for words people type in English letters.
// Each line is "english हिंदी" pairs. Anything missing is spelled by the rules
// in hindi-speech.js, so add a word here only when the rules get it wrong or
// when it is common enough to be worth fixing in place.

const NAMES = `
aadarsh आदर्श aaditya आदित्य aakash आकाश aarav आरव aarti आरती aashish आशीष abdul अब्दुल abhay अभय abhinav अभिनव
abhishek अभिषेक aditi अदिति aditya आदित्य afzal अफ़ज़ल agarwal अग्रवाल aggarwal अग्रवाल ahmad अहमद ahmed अहमद ajay अजय
ajit अजीत akash आकाश akhil अखिल akhilesh अखिलेश akshay अक्षय ali अली alok आलोक aman अमन amar अमर ambani अंबानी amit अमित
amitabh अमिताभ amrit अमृत anand आनंद ananya अनन्या aniket अनिकेत anil अनिल anirudh अनिरुद्ध anita अनीता anjali अंजलि
ankit अंकित ankita अंकिता ankur अंकुर ansari अंसारी anshul अंशुल anuj अनुज anurag अनुराग anushka अनुष्का apoorva अपूर्वा
arjun अर्जुन arora अरोड़ा arun अरुण arvind अरविंद arya आर्य aryan आर्यन asha आशा ashish आशीष ashok अशोक ashutosh आशुतोष
ashwin अश्विन atul अतुल avinash अविनाश ayush आयुष ayushi आयुषी azad आज़ाद babu बाबू bajaj बजाज balaji बालाजी banerjee बनर्जी
bansal बंसल begum बेगम bharat भारत bharti भारती bhardwaj भारद्वाज bhaskar भास्कर bhatia भाटिया bhatt भट्ट bhavesh भावेश
bhavna भावना bhavya भव्य bhosale भोसले bhupendra भूपेंद्र bose बोस chandan चंदन chandra चंद्र chatterjee चटर्जी
chaturvedi चतुर्वेदी chaudhary चौधरी chaudhari चौधरी choudhary चौधरी chowdhury चौधरी chauhan चौहान chetan चेतन chirag चिराग
chopra चोपड़ा das दास dasgupta दासगुप्ता deepa दीपा deepak दीपक deepika दीपिका desai देसाई deshmukh देशमुख
deshpande देशपांडे dev देव devendra देवेंद्र devi देवी dhananjay धनंजय dharmendra धर्मेंद्र dhruv ध्रुव dilip दिलीप dinesh दिनेश
disha दिशा divya दिव्या dixit दीक्षित dubey दुबे dwivedi द्विवेदी farhan फ़रहान fatima फ़ातिमा gajendra गजेंद्र gandhi गांधी
ganesh गणेश garg गर्ग gaurav गौरव gautam गौतम gayatri गायत्री geeta गीता ghosh घोष gill गिल gopal गोपाल govind गोविंद
goyal गोयल gupta गुप्ता gurpreet गुरप्रीत hardik हार्दिक hari हरि harish हरीश harpreet हरप्रीत harsh हर्ष harsha हर्षा
harshit हर्षित hemant हेमंत himanshu हिमांशु hussain हुसैन imran इमरान indra इंद्र irfan इरफ़ान ishaan ईशान ishan ईशान
ishita इशिता iyer अय्यर jadhav जाधव jagdish जगदीश jain जैन jaiswal जायसवाल jatin जतिन javed जावेद jay जय jaya जया
jayesh जयेश jha झा jitendra जितेंद्र joshi जोशी jyoti ज्योति kabir कबीर kailash कैलाश kajal काजल kamal कमल kamlesh कमलेश
kapil कपिल kapoor कपूर karan करण karthik कार्तिक kartik कार्तिक kashyap कश्यप kaur कौर kavita कविता kavya काव्या khan ख़ान
khanna खन्ना khushi ख़ुशी kiran किरण kishan किशन kishore किशोर komal कोमल krishna कृष्णा krishnan कृष्णन kulkarni कुलकर्णी
kumar कुमार kumari कुमारी kunal कुणाल lakshmi लक्ष्मी lal लाल lalit ललित lata लता laxmi लक्ष्मी lokesh लोकेश madan मदन
madhav माधव madhu मधु madhuri माधुरी mahendra महेंद्र mahesh महेश malhotra मल्होत्रा malik मलिक manish मनीष manisha मनीषा
manjeet मनजीत manoj मनोज mansi मानसी mayank मयंक meena मीना meera मीरा mehra मेहरा mehta मेहता mishra मिश्रा misra मिश्रा
mittal मित्तल modi मोदी mohammad मोहम्मद mohammed मोहम्मद mohan मोहन mohit मोहित mohd मोहम्मद mukesh मुकेश mukherjee मुखर्जी
muskan मुस्कान naidu नायडू nair नायर naman नमन nandini नंदिनी narayan नारायण narendra नरेंद्र naresh नरेश naveen नवीन
navneet नवनीत neelam नीलम neeraj नीरज neetu नीतू neha नेहा nidhi निधि nikhil निखिल nikita निकिता nilesh निलेश nisha निशा
nishant निशांत nitesh नितेश nitin नितिन nitish नीतीश omkar ओमकार pal पाल pallavi पल्लवी pandey पांडे pandit पंडित
pankaj पंकज parth पार्थ parmar परमार patel पटेल patil पाटिल pathak पाठक pawan पवन pawar पवार pooja पूजा prabhat प्रभात
pradeep प्रदीप prajapati प्रजापति prakash प्रकाश pramod प्रमोद pranav प्रणव prasad प्रसाद prashant प्रशांत prateek प्रतीक
pratik प्रतीक praveen प्रवीण preeti प्रीति prem प्रेम prince प्रिंस priya प्रिया priyanka प्रियंका puja पूजा puneet पुनीत
purohit पुरोहित rachna रचना radha राधा raghav राघव rahman रहमान rahul राहुल raj राज raja राजा rajan राजन rajat रजत
rajeev राजीव rajendra राजेंद्र rajesh राजेश rajiv राजीव rajkumar राजकुमार rajni रजनी rajput राजपूत raju राजू rakesh राकेश
ram राम raman रमन ramesh रमेश rana राणा rani रानी ranjan रंजन ranjeet रंजीत rao राव rashmi रश्मि rastogi रस्तोगी
rathod राठौड़ rathore राठौड़ raut राउत ravi रवि ravindra रविंद्र rawat रावत reddy रेड्डी reena रीना rekha रेखा renu रेणु
riddhi रिद्धि rishabh ऋषभ rishi ऋषि ritesh रितेश ritika ऋतिका ritu ऋतु riya रिया rohan रोहन rohit रोहित roshan रोशन
roy रॉय ruchi रुचि rupesh रुपेश sachin सचिन sagar सागर sahil साहिल sahu साहू saini सैनी sakshi साक्षी salman सलमान
sameer समीर samir समीर sandeep संदीप sanjana संजना sanjay संजय sanjeev संजीव sanket संकेत santosh संतोष sapna सपना
sarita सरिता satish सतीश satyam सत्यम saurabh सौरभ savita सविता saxena सक्सेना seema सीमा shah शाह shahrukh शाहरुख़
shaikh शेख़ sheikh शेख़ shailesh शैलेश shalini शालिनी shankar शंकर sharma शर्मा shashank शशांक sheetal शीतल shetty शेट्टी
shinde शिंदे shiv शिव shivam शिवम shivani शिवानी shreya श्रेया shri श्री shrivastava श्रीवास्तव shruti श्रुति shubham शुभम
shukla शुक्ला shyam श्याम siddharth सिद्धार्थ simran सिमरन singh सिंह sinha सिन्हा smita स्मिता sneha स्नेहा solanki सोलंकी
soni सोनी sonu सोनू srivastava श्रीवास्तव subhash सुभाष sudhir सुधीर sujata सुजाता suman सुमन sumit सुमित sunil सुनील
sunita सुनीता suraj सूरज surendra सुरेंद्र suresh सुरेश sushil सुशील sushma सुषमा swati स्वाति tanvi तन्वी tanya तान्या
tarun तरुण tejas तेजस thakur ठाकुर thapa थापा tiwari तिवारी tomar तोमर tripathi त्रिपाठी trivedi त्रिवेदी tushar तुषार
uday उदय ujjwal उज्ज्वल uma उमा umesh उमेश upadhyay उपाध्याय usha उषा utkarsh उत्कर्ष vaibhav वैभव vandana वंदना
varma वर्मा varun वरुण ved वेद verma वर्मा vicky विक्की vijay विजय vikas विकास vikram विक्रम vikrant विक्रांत vinay विनय
vineet विनीत vinod विनोद vipin विपिन viraj विराज virat विराट virendra वीरेंद्र vishal विशाल vishnu विष्णु vishwakarma विश्वकर्मा
vivek विवेक vyas व्यास yadav यादव yash यश yashraj यशराज yogesh योगेश yogi योगी yuvraj युवराज zoya ज़ोया
aakriti आकृति abhijeet अभिजीत alisha अलीशा amandeep अमनदीप anmol अनमोल bhuvan भुवन bilal बिलाल chandni चाँदनी darshan दर्शन dhiraj धीरज faizan फ़ैज़ान gagan गगन girish गिरीश gulshan गुलशन heena हीना hitesh हितेश inder इंदर jasmeet जसमीत kanika कनिका ketan केतन lavanya लावण्या mahima महिमा manpreet मनप्रीत megha मेघा milind मिलिंद mithun मिथुन monika मोनिका mudit मुदित nagesh नागेश namrata नम्रता naseem नसीम niraj नीरज parul पारुल payal पायल piyush पीयूष poonam पूनम prachi प्राची prerna प्रेरणा radhika राधिका rajeshwari राजेश्वरी rehan रेहान rukmini रुक्मिणी sadhna साधना sajid साजिद sandhya संध्या sarvesh सर्वेश shabnam शबनम shakti शक्ति shilpa शिल्पा sohail सोहेल sonam सोनम sourav सौरव sudha सुधा surbhi सुरभि taran तरन tejaswini तेजस्विनी trisha तृषा tulsi तुलसी urmila उर्मिला vaishali वैशाली vasudha वसुधा vidya विद्या yamini यामिनी zakir ज़ाकिर bisht बिष्ट chawla चावला dhawan धवन gaikwad गायकवाड़ kamble कांबले khurana खुराना kohli कोहली mahajan महाजन negi नेगी oberoi ओबेरॉय rajawat राजावत sachdeva सचदेवा sethi सेठी sodhi सोढ़ी talwar तलवार tandon टंडन vaidya वैद्य walia वालिया aryan आर्यन amarjeet अमरजीत ashwini अश्विनी bablu बबलू bunty बंटी chetna चेतना chintu चिंटू damini दामिनी darshana दर्शना deva देवा
digvijay दिग्विजय divyansh दिव्यांश ekta एकता gokul गोकुल golu गोलू govinda गोविंदा hemlata हेमलता indu इंदु jagat जगत jasleen जसलीन jaspreet जसप्रीत
jignesh जिग्नेश juhi जूही kailas कैलास kalpana कल्पना kamla कमला kanchan कंचन keshav केशव kirti कीर्ति kuldeep कुलदीप kush कुश lucky लकी
mamta ममता mandeep मनदीप mehul मेहुल minakshi मीनाक्षी mona मोना monu मोनू mustafa मुस्तफ़ा nagma नग़मा nazim नाज़िम nisar निसार omprakash ओमप्रकाश
paras पारस parvati पार्वती pinki पिंकी pintu पिंटू prabhakar प्रभाकर prachi प्राची pragya प्रज्ञा pritam प्रीतम purnima पूर्णिमा rajni रजनी rakhi राखी
rohini रोहिणी rupali रुपाली sagarika सागरिका salim सलीम samar समर sana सना sandhya संध्या sangeeta संगीता sanya सान्या sarika सारिका sharad शरद
shabana शबाना shubhangi शुभांगी sourabh सौरभ sudarshan सुदर्शन sukhdev सुखदेव sultan सुल्तान surya सूर्य tanu तनु tara तारा tina टीना
trilok त्रिलोक tripti तृप्ति urvashi उर्वशी varsha वर्षा vedant वेदांत vibha विभा vijaya विजया vinayak विनायक yusuf यूसुफ़ zaid ज़ैद
bhagat भगत bisen बिसेन chaudhry चौधरी chavan चव्हाण dalal दलाल dhillon ढिल्लों dutta दत्ता ganguly गांगुली gaikwad गायकवाड़ goswami गोस्वामी
grover ग्रोवर gujjar गुज्जर jat जाट kale काले khatri खत्री khandelwal खंडेलवाल kadam कदम lodhi लोधी maheshwari माहेश्वरी maurya मौर्य
meshram मेश्राम mondal मंडल nanda नंदा nigam निगम pande पांडे patidar पाटीदार patra पात्रा rai राय rajak रजक sarkar सरकार
sen सेन shekhawat शेखावत sidhu सिद्धू solanki सोलंकी swami स्वामी tyagi त्यागी vora वोरा vaishnav वैष्णव wagh वाघ walia वालिया
`;

const HINGLISH = `
aa आ aaj आज aao आओ aap आप aapka आपका aapke आपके aapki आपकी aapko आपको aapne आपने ab अब abhi अभी accha अच्छा achha अच्छा
acha अच्छा achhe अच्छे ache अच्छे achhi अच्छी achi अच्छी aise ऐसे aisa ऐसा aisi ऐसी aur और aata आता aate आते aati आती
aaya आया aaye आए aayi आई baad बाद baar बार baat बात badhiya बढ़िया badiya बढ़िया bada बड़ा bade बड़े badi बड़ी bahut बहुत
bohot बहुत bohut बहुत bahot बहुत bhai भाई bhaiya भैया bhaiyya भैया bhej भेज bheja भेजा bheje भेजे bheji भेजी bhejo भेजो
bhejna भेजना bhi भी bhagwan भगवान bilkul बिल्कुल bolo बोलो bol बोल bola बोला bata बता batao बताओ beta बेटा behen बहन
behan बहन chahiye चाहिए chal चल chalo चलो chala चला chalu चालू dada दादा dekh देख dekho देखो dekha देखा dekhte देखते
dhanyavad धन्यवाद dhanyawad धन्यवाद dhanyavaad धन्यवाद dhanyawaad धन्यवाद didi दीदी dil दिल din दिन diya दिया diye दिए
do दो dost दोस्त doston दोस्तों dosto दोस्तों ek एक gaya गया gaye गए gayi गई ghar घर gazab ग़ज़ब ha हा haha हाहा haan हाँ
han हाँ hai है hain हैं ham हम hum हम hamara हमारा hamare हमारे hamesha हमेशा har हर ho हो hoga होगा hona होना hota होता
hua हुआ hu हूँ hoon हूँ hun हूँ ho हो hi ही idhar इधर isi इसी iska इसका iske इसके iski इसकी isko इसको ise इसे is इस ja जा jab जब jaan जान jai जय
jaldi जल्दी janam जन्म janamdin जन्मदिन janmdin जन्मदिन jao जाओ jaise जैसे ji जी jeet जीत jeeto जीतो jo जो ka का kaam काम
kaise कैसे kaisa कैसा kaisi कैसी kab कब kabhi कभी kahan कहाँ kal कल kar कर karo करो karna करना karta करता karte करते
karenge करेंगे kaun कौन ke के ki की khel खेल khelo खेलो khelte खेलते khub ख़ूब khush ख़ुश kitna कितना kitne कितने ko को koi कोई
kuch कुछ kya क्या kyu क्यों kyun क्यों kyunki क्योंकि lagta लगता laga लगा liye लिए log लोग lo लो maa माँ main मैं mai मैं
mast मस्त maza मज़ा mazaa मज़ा maja मज़ा mata माता mein में me में mera मेरा mere मेरे meri मेरी mujhe मुझे mummy मम्मी
mubarak मुबारक chai चाय chay चाय pi पी piyo पियो kam कम awaaz आवाज़ awaz आवाज़ pehli पहली pahli पहली pahla पहला aayegi आएगी aayega आएगा aayenge आएँगे aana आना jana जाना jaana जाना jaata जाता jeetna जीतना jeete जीते banoge बनोगे bano बनो banna बनना bana बना banaya बनाया pyari प्यारी pyara प्यारा na ना naa ना hone होने honge होंगे hoti होती hote होते rakho रखो rakhna रखना milo मिलो milna मिलना samajh समझ sach सच sacchi सच्ची jhoot झूठ subah सुबह shaam शाम aadmi आदमी ladka लड़का ladki लड़की bacha बच्चा baccha बच्चा bache बच्चे gaadi गाड़ी gari गाड़ी ganda गंदा tez तेज़ dheere धीरे kharab ख़राब galat ग़लत lag लग laal लाल neela नीला dono दोनों teen तीन char चार chaar चार paanch पाँच das दस hazaro हज़ारों logon लोगों ghanta घंटा mahina महीना saalon सालों desh देश hindustan हिंदुस्तान hindi हिंदी mila मिला mile मिले mili मिली milega मिलेगा aage आगे apna अपना apne अपने apni अपनी agar अगर lekin लेकिन magar मगर bas बस bohat बहुत chota छोटा chote छोटे dhyan ध्यान duniya दुनिया garam गरम gareeb ग़रीब gana गाना gaana गाना bajao बजाओ jeena जीना khana खाना kha खा khao खाओ pani पानी kripya कृपया maar मार maaro मारो madad मदद mehnat मेहनत padhai पढ़ाई sunao सुनाओ swagat स्वागत tarah तरह tarike तरीके waqt वक़्त zyada ज़्यादा jyada ज़्यादा mubarak मुबारक naam नाम nahi नहीं nahin नहीं nai नहीं namaste नमस्ते namaskar नमस्कार naya नया ne ने pa पा paaji पाजी
paisa पैसा paise पैसे papa पापा par पर pe पे pehla पहला pehle पहले phir फिर fir फिर pyaar प्यार pyar प्यार raha रहा
rahe रहे rahi रही raho रहो raat रात sab सब sabse सबसे sabko सबको sahi सही saal साल sath साथ saath साथ se से shubh शुभ
shukriya शुक्रिया shaandar शानदार shandar शानदार shandaar शानदार suno सुनो tak तक tera तेरा tere तेरे teri तेरी tha था
thi थी thoda थोड़ा to तो toh तो tu तू tum तुम tumhara तुम्हारा tumhare तुम्हारे tumko तुमको ustad उस्ताद us उस uska उसका
uske उसके usko उसको vah वाह wah वाह waah वाह wala वाला wale वाले wali वाली ye ये yeh यह yaar यार yar यार yahan यहाँ
woh वो wo वो zabardast ज़बरदस्त jabardast ज़बरदस्त zindabad ज़िंदाबाद zindagi ज़िंदगी jeetega जीतेगा jiyo जियो lage लगे
raho रहो hazar हज़ार hazaar हज़ार lakh लाख crore करोड़ sau सौ ganga गंगा mahadev महादेव hanuman हनुमान sita सीता radhe राधे
shree श्री om ओम allah अल्लाह salam सलाम waheguru वाहेगुरु aadab आदाब diwali दिवाली holi होली eid ईद dada दादा nana नाना
`;

const ENGLISH = `
a अ account अकाउंट all ऑल alert अलर्ट amazing अमेज़िंग amazon अमेज़न and एंड app ऐप are आर army आर्मी awesome ऑसम axis एक्सिस
baby बेबी bank बैंक best बेस्ट beautiful ब्यूटीफुल big बिग birthday बर्थडे boss बॉस bro ब्रो brother ब्रदर bye बाय
channel चैनल chat चैट chicken चिकन code कोड coffee कॉफ़ी congrats कॉन्ग्रैट्स congratulations कॉन्ग्रैचुलेशन्स content कॉन्टेंट
cool कूल cred क्रेड crazy क्रेज़ी day डे dear डियर dinner डिनर donation डोनेशन donate डोनेट donated डोनेटेड dream ड्रीम
enjoy एंजॉय epic एपिक fan फ़ैन fans फ़ैन्स fantastic फ़ैंटास्टिक fire फ़ायर first फ़र्स्ट follow फ़ॉलो for फ़ॉर free फ़्री
friend फ़्रेंड friends फ़्रेंड्स from फ़्रॉम fun फ़न game गेम gamer गेमर games गेम्स gameplay गेमप्ले gaming गेमिंग gift गिफ़्ट
give गिव go गो god गॉड good गुड google गूगल great ग्रेट guru गुरु guys गाइज़ happy हैप्पी have हैव headshot हेडशॉट hello हेलो
help हेल्प hero हीरो hey हे hii हाय house हाउस how हाउ i आई india इंडिया indian इंडियन jersey जर्सी keep कीप king किंग
laptop लैपटॉप legend लेजेंड level लेवल like लाइक live लाइव lol लोल long लॉन्ग love लव lots लॉट्स luck लक man मैन match मैच
minecraft माइनक्राफ़्ट miss मिस mobile मोबाइल money मनी more मोर morning मॉर्निंग movie मूवी mr मिस्टर mrs मिसेज़ ms मिस music म्यूज़िक
my माय name नेम new न्यू next नेक्स्ट nice नाइस night नाइट no नो noob नूब now नाउ of ऑफ़ ok ओके okay ओके on ऑन one वन op ओपी
party पार्टी payment पेमेंट pay पे paytm पेटीएम phone फ़ोन phonepe फ़ोनपे bharatpe भारतपे gpay जीपे pizza पिज़्ज़ा play प्ले player प्लेयर
please प्लीज़ plz प्लीज़ pls प्लीज़ power पावर pro प्रो proud प्राउड pubg पबजी queen क्वीन received रिसीव्ड respect रिस्पेक्ट
rocks रॉक्स rupee रुपये rupees रुपये rupaye रुपये rupay रुपये rupaiye रुपये rupiya रुपये rs रुपये sent सेंट server सर्वर shop शॉप
sir सर sister सिस्टर sniper स्नाइपर so सो song सॉन्ग special स्पेशल squad स्क्वॉड star स्टार stay स्टे store स्टोर stream स्ट्रीम
streamer स्ट्रीमर streams स्ट्रीम्स streaming स्ट्रीमिंग subscribe सब्सक्राइब subscriber सब्सक्राइबर super सुपर superb सुपर्ब
supercharged सुपरचार्ज्ड support सपोर्ट supporter सपोर्टर sweet स्वीट team टीम thank थैंक thanks थैंक्स thanku थैंक्यू
thankyou थैंक्यू the द this दिस time टाइम today टुडे top टॉप traders ट्रेडर्स enterprises एंटरप्राइज़ेज़ try ट्राय
unknown अननोन anonymous एनॉनिमस user यूज़र valorant वैलोरेंट very वेरी video वीडियो videos वीडियोज़ voice वॉइस watching वॉचिंग
we वी welcome वेलकम well वेल what व्हॉट win विन winner विनर with विद work वर्क world वर्ल्ड wow वाओ you यू your योर youre योर
youtube यूट्यूब yes यस private प्राइवेट limited लिमिटेड pvt प्राइवेट ltd लिमिटेड mom मॉम dad डैड freefire फ़्रीफ़ायर chocolate चॉकलेट
keyboard कीबोर्ड mouse माउस camera कैमरा mic माइक setup सेटअप stop स्टॉप start स्टार्ट tea टी lunch लंच food फ़ूड year ईयर
its इट्स dont डोंट im आईएम lets लेट्स cant कांट thats दैट्स that दैट they दे was वॉज़ will विल can कैन call कॉल not नॉट be बी been बीन
always ऑलवेज़ never नेवर big बिग bigger बिगर brilliant ब्रिलियंट clutch क्लच every एवरी everyone एवरीवन got गॉट here हियर just जस्ट
little लिटिल made मेड make मेक miss मिस need नीड our आवर per पर people पीपल perfect परफ़ेक्ट really रियली request रिक्वेस्ट room रूम
see सी shot शॉट small स्मॉल take टेक tomorrow टुमॉरो tonight टुनाइट too टू watch वॉच when व्हेन where व्हेयर who हू why व्हाय
wish विश wishes विशेज़ wonderful वंडरफ़ुल subscribers सब्सक्राइबर्स by बाय say से said सेड played प्लेड family फ़ैमिली yesterday यस्टरडे exam एग्ज़ाम exams एग्ज़ाम्स number नंबर which विच his हिज़ her हर him हिम she शी than दैन then देन after आफ़्टर before बिफ़ोर again अगेन first फ़र्स्ट second सेकंड last लास्ट win विन won वॉन lose लूज़ lost लॉस्ट playing प्लेइंग player प्लेयर coming कमिंग going गोइंग getting गेटिंग doing डूइंग being बीइंग came केम day डे days डेज़ week वीक month मंथ hour आवर minute मिनट school स्कूल college कॉलेज job जॉब office ऑफ़िस class क्लास computer कंप्यूटर internet इंटरनेट charger चार्जर headphone हेडफ़ोन link लिंक online ऑनलाइन offline ऑफ़लाइन rank रैंक kill किल kills किल्स map मैप gun गन car कार bike बाइक cricket क्रिकेट football फ़ुटबॉल goal गोल target टारगेट complete कम्प्लीट challenge चैलेंज giveaway गिवअवे reply रिप्लाई comment कमेंट share शेयर member मेंबर membership मेंबरशिप face फ़ेस cam कैम reveal रिवील ready रेडी keep कीप sorry सॉरी hard हार्ड easy ईज़ी funny फ़नी cute क्यूट smart स्मार्ट strong स्ट्रॉन्ग real रियल true ट्रू life लाइफ़ heart हार्ट heavy हेवी mood मूड vibe वाइब vibes वाइब्स luck लक it इट up अप back बैक out आउट any एनी way वे better बेटर old ओल्ड high हाई low लो play प्ले
`;

// Words that exist in both languages, as said in an English sentence.
const BOTH = `
is इज़ to टू me मी do डू main मेन hi हाय us अस the द so सो he ही par पार log लॉग
`;

// Words written in capitals that are said letter by letter.
const SPELLED = new Set('bgmi gg gta upi hdfc sbi icici idfc pnb dj pc tv ig yt mvp atm id rcb csk kkr ipl ceo usa uk bhk vip lt'.split(' '));

function parse(block) {
  const map = new Map();
  const parts = block.trim().split(/\s+/);
  for (let i = 0; i + 1 < parts.length; i += 2) {
    if (!/^[a-z]+$/.test(parts[i]) || /[a-z]/i.test(parts[i + 1])) {
      throw new Error(`Bad word pair near "${parts[i]} ${parts[i + 1]}"`);
    }
    if (!map.has(parts[i])) map.set(parts[i], parts[i + 1]);
  }
  return map;
}

const NAME_WORDS = parse(NAMES);
const HINGLISH_WORDS = parse(HINGLISH);
const ENGLISH_WORDS = parse(ENGLISH);
const IN_ENGLISH = parse(BOTH);
// A spelling in more than one group takes the name first, then Hinglish.
const WORDS = new Map([...ENGLISH_WORDS, ...HINGLISH_WORDS, ...NAME_WORDS]);

module.exports = { WORDS, NAME_WORDS, HINGLISH_WORDS, ENGLISH_WORDS, IN_ENGLISH, SPELLED };
