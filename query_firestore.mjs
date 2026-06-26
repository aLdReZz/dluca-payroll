import { initializeApp } from 'firebase/app';
import { getFirestore, doc, getDoc, collection, query, where, getDocs } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: "AIzaSyAQDJXD3ilxvk3yPyQMa22nEw5tWhTinnI",
  authDomain: "dluca-v2.firebaseapp.com",
  projectId: "dluca-v2",
  storageBucket: "dluca-v2.firebasestorage.app",
  messagingSenderId: "709383319818",
  appId: "1:709383319818:web:de4f1bde01dcb88412caf3",
  measurementId: "G-ECT43YVHFE",
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

async function queryJieeData() {
  try {
    console.log('Querying Firestore for Jiee\'s data...\n');

    // Get staffRecords meta
    const metaRef = doc(db, 'app_data', 'staffRecords__meta');
    const metaSnap = await getDoc(metaRef);

    if (metaSnap.exists()) {
      const metaData = metaSnap.data();
      console.log('Staff Records Meta:');
      console.log(JSON.stringify(metaData, null, 2));

      const chunkCount = metaData.chunkCount || 0;
      console.log(`\nFound ${chunkCount} chunks of staff records\n`);

      let allRecords = [];
      for (let i = 0; i < chunkCount; i++) {
        const chunkRef = doc(db, 'app_data', `staffRecords__chunk_${i}`);
        const chunkSnap = await getDoc(chunkRef);
        if (chunkSnap.exists()) {
          const chunkData = chunkSnap.data();
          if (chunkData.items && chunkData.items.length > 0) {
            allRecords.push(...chunkData.items);
          }
        }
      }

      console.log(`Total staff records: ${allRecords.length}\n`);

      // Filter for Jiee (employee ID 4)
      const jieeRecords = allRecords.filter(record => {
        const employeeId = String(record.employeeId || record.id || '');
        return employeeId === '4' ||
               (record.name && record.name.toLowerCase().includes('jiee')) ||
               (record.firstName && record.firstName.toLowerCase().includes('jiee'));
      });

      console.log(`Jiee's records found: ${jieeRecords.length}`);
      if (jieeRecords.length > 0) {
        console.log('\n--- Jiee\'s Data ---');
        jieeRecords.forEach((record, i) => {
          console.log(`\nRecord ${i + 1}:`);
          console.log(JSON.stringify(record, null, 2));
        });
      } else {
        console.log('\nNo records found for Jiee in staffRecords');
      }

      // Show all unique employee names in the data
      const names = new Set();
      allRecords.forEach(r => {
        if (r.name) names.add(r.name);
        if (r.firstName) names.add(r.firstName);
      });
      console.log('\n--- All employees in staffRecords ---');
      console.log(Array.from(names).sort().join(', '));
    } else {
      console.log('No staffRecords meta document found');
    }

    // Check per-employee attendance copy
    console.log('\n--- Checking attendance_4 (per-employee copy) ---');
    const attendanceRef = doc(db, 'app_data', 'attendance_4');
    const attendanceSnap = await getDoc(attendanceRef);
    if (attendanceSnap.exists()) {
      const attendanceData = attendanceSnap.data();
      const items = attendanceData.items || [];
      console.log(`Found ${items.length} attendance records in attendance_4`);
      if (items.length > 0) {
        console.log('\nSample records (first 3):');
        items.slice(0, 3).forEach((item, i) => {
          console.log(`\n  Record ${i + 1}:`);
          console.log(JSON.stringify(item, null, 2));
        });
      }
    } else {
      console.log('No attendance_4 document found');
    }

    // Check orphaned chunks
    console.log('\n--- Checking for orphaned staffRecords chunks ---');
    let orphanCount = 0;
    let totalOrphanedItems = 0;
    for (let i = 0; i < 20; i++) {
      const chunkRef = doc(db, 'app_data', `staffRecords__chunk_${i}`);
      const chunkSnap = await getDoc(chunkRef);
      if (chunkSnap.exists()) {
        const chunkData = chunkSnap.data();
        const items = chunkData.items || [];
        if (items.length > 0) {
          orphanCount++;
          totalOrphanedItems += items.length;
        }
      }
    }
    console.log(`Found ${orphanCount} non-empty chunks with total ${totalOrphanedItems} items`);

  } catch (error) {
    console.error('Error querying Firestore:', error.message);
    console.error(error);
  }
}

queryJieeData();