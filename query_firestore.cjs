const admin = require('firebase-admin');

// Initialize Firebase Admin
admin.initializeApp({
  projectId: 'dluca-v2'
});

const db = admin.firestore();

async function queryEmployeeData() {
  try {
    console.log('Querying Firestore for employee data...\n');

    // Get staffRecords meta
    const metaDoc = await db.collection('app_data').doc('staffRecords__meta').get();
    if (metaDoc.exists) {
      const metaData = metaDoc.data();
      console.log('Staff Records Meta:', JSON.stringify(metaData, null, 2));

      // Get all chunks
      const chunkCount = metaData.chunkCount || 0;
      console.log(`\nFound ${chunkCount} chunks of staff records`);

      let allRecords = [];
      for (let i = 0; i < chunkCount; i++) {
        const chunkDoc = await db.collection('app_data').doc(`staffRecords__chunk_${i}`).get();
        if (chunkDoc.exists) {
          const chunkData = chunkDoc.data();
          if (chunkData.items && chunkData.items.length > 0) {
            allRecords.push(...chunkData.items);
          }
        }
      }

      console.log(`\nTotal staff records: ${allRecords.length}`);

      // Filter for Jiee (employee ID 4)
      const jieeRecords = allRecords.filter(record => {
        const employeeId = record.employeeId || record.id;
        return employeeId === '4' ||
               (record.name && record.name.toLowerCase().includes('jiee')) ||
               (record.firstName && record.firstName.toLowerCase().includes('jiee'));
      });

      console.log(`\nJiee's records: ${jieeRecords.length}`);
      if (jieeRecords.length > 0) {
        console.log('\nJiee\'s data:');
        console.log(JSON.stringify(jieeRecords, null, 2));
      } else {
        console.log('\nNo records found for Jiee');
      }
    } else {
      console.log('No staffRecords meta document found');
    }

    // Also check for per-employee attendance copy
    console.log('\nChecking per-employee attendance copy for Jiee (ID: 4)...');
    const attendanceDoc = await db.collection('app_data').doc('attendance_4').get();
    if (attendanceDoc.exists) {
      const attendanceData = attendanceDoc.data();
      console.log('Found attendance_4 document:', JSON.stringify(attendanceData, null, 2));
    } else {
      console.log('No attendance_4 document found');
    }

  } catch (error) {
    console.error('Error querying Firestore:', error);
  } finally {
    admin.app().delete();
  }
}

queryEmployeeData();