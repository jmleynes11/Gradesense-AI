import LoadingState from "../../components/LoadingState";
import StatCard from "../../components/StatCard";
import PageHeader from "../../components/PageHeader";
import { api } from "../../services/api";
import { useAsyncData } from "../../hooks/useAsyncData";

export default function AdminDashboard() {
  const { data, loading, error } = useAsyncData(api.adminDashboard, []);
  if (loading || error) return <LoadingState pageTitle="Admin Dashboard" label="Loading records" error={error} />;
  return (
    <div className="space-y-4">
      <PageHeader title="Admin Dashboard" />
      <div className="grid gap-3 min-[360px]:grid-cols-2 sm:gap-4 xl:grid-cols-3">
        <StatCard label="Total Teachers" value={data?.totalTeachers} />
        <StatCard label="Total Students" value={data?.totalStudents} />
        <StatCard label="Total Users" value={data?.totalUsers} />
        <StatCard label="Total Assessments" value={data?.totalAssessments} />
        <StatCard label="Total Subjects" value={data?.totalSubjects} />
        <StatCard label="Total Quiz Games" value={data?.totalQuizGames} />
      </div>
    </div>
  );
}
