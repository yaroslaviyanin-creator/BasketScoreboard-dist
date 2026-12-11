import unittest

import tournament_groups as groups
import tournament_schedule as schedule


def result(m, a=21, b=10):
    m.update(status='finished', scoreA=a, scoreB=b, winnerId=m['teamAId' if a>b else 'teamBId'])


class TournamentGroupsTest(unittest.TestCase):
    def setUp(self):
        self.tr = dict(teams=[], schedule=[])
        schedule.load_preset(self.tr)
        groups.refresh(self.tr)
        self.by_id = {m['id']:m for m in self.tr['schedule']}

    def test_seed_only_after_pool_is_complete_and_hand_override(self):
        pool = [m for m in self.tr['schedule'] if m.get('gender') == 'М' and m['label'] == 'Группа А']
        q = self.by_id[groups.mid('15:00')]
        for m in pool[:-1]:
            result(m)
        groups.refresh(self.tr)
        self.assertIsNone(q['teamAId'])
        result(pool[-1]); groups.refresh(self.tr)
        a = next(g for g in self.tr['groups'] if g['gender']=='М' and g['name']=='А')
        self.assertEqual(q['teamAId'], a['rows'][0]['teamId'])
        self.assertIsNone(q['teamBId'])
        q.update(teamAId='manual',overrideA=True)
        groups.refresh(self.tr)
        self.assertEqual(q['teamAId'],'manual')

    def test_entire_playoff_and_loser_paths(self):
        for m in self.tr['schedule']:
            if groups.group_name(m):
                result(m)
        groups.refresh(self.tr)
        for time in ('15:00','15:15','16:00','16:15','15:30','15:45','16:30','16:45'):
            m = self.by_id[groups.mid(time)]
            self.assertTrue(m['teamAId'] and m['teamBId'], time)
            result(m); groups.refresh(self.tr)
        for semi1, semi2, final, third in (('15:30','15:45','17:30','17:00'), ('16:30','16:45','17:45','17:15')):
            a, b = [self.by_id[groups.mid(t)] for t in (semi1,semi2)]
            self.assertEqual(self.by_id[groups.mid(final)]['teamAId'],a['winnerId'])
            self.assertEqual(self.by_id[groups.mid(final)]['teamBId'],b['winnerId'])
            self.assertEqual(self.by_id[groups.mid(third)]['teamAId'],a['teamBId'])
            self.assertEqual(self.by_id[groups.mid(third)]['teamBId'],b['teamBId'])

    def test_head_to_head_before_total_points_and_reimport(self):
        matches = [dict(teamAId=a,teamBId=b) for a,b in [('X','Y'),('Y','Z'),('Z','X')]]
        result(matches[0],21,5); result(matches[1],20,21); result(matches[2],21,15)
        rows, done = groups.group_table(matches, {})
        self.assertEqual((rows[0]['teamId'], done),('Z',3))
        # X и Y с равным числом побед: X идёт первым даже при меньшей сумме.
        matches = [dict(teamAId=a,teamBId=b) for a,b in [('X','Y'),('X','Z'),('Y','W'),('Z','W')]]
        for m, score in zip(matches,[(10,9),(0,21),(21,4),(21,1)]):
            result(m,*score)
        rows, _ = groups.group_table(matches, {})
        x,y = [next(r for r in rows if r['teamId']==tid) for tid in ('X','Y')]
        self.assertLess(x['pointsFor'],y['pointsFor']); self.assertLess(x['rank'],y['rank'])
        count = len(self.tr['schedule']); schedule.load_preset(self.tr)
        self.assertEqual(len(self.tr['schedule']),count)


if __name__ == '__main__':
    unittest.main()
